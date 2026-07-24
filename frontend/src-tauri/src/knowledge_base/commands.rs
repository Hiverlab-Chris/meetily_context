use super::cache::KB_CONTEXT_CACHE;
use crate::database::models::MeetingContextDoc;
use crate::database::repositories::context_doc::ContextDocsRepository;
use crate::state::AppState;
use crate::summary::llm_client;
use crate::summary::service::SummaryService;
use log::{error as log_error, info as log_info};
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime};
use uuid::Uuid;

/// Upper bound on the knowledge-base context string sent to the LLM per Q&A
/// question, mirroring the transcript char budget in useLiveQA.ts. Keeps
/// prompts (and therefore latency) bounded even with a large knowledge base.
const MAX_KB_CONTEXT_CHARS: usize = 6000;

#[derive(Debug, Serialize, Deserialize)]
pub struct AskQuestionResponse {
    pub answer: String,
}

#[tauri::command]
pub async fn api_kb_create_doc(
    state: tauri::State<'_, AppState>,
    meeting_id: String,
    title: String,
    body: String,
    source_type: Option<String>,
) -> Result<MeetingContextDoc, String> {
    log_info!("api_kb_create_doc called for meeting_id: {}", meeting_id);
    let pool = state.db_manager.pool();
    let id = Uuid::new_v4().to_string();
    let source_type = source_type.unwrap_or_else(|| "manual".to_string());

    let doc = ContextDocsRepository::create(pool, &id, &meeting_id, &title, &body, &source_type)
        .await
        .map_err(|e| {
            log_error!("Failed to create context doc for {}: {}", meeting_id, e);
            e.to_string()
        })?;

    KB_CONTEXT_CACHE.invalidate(&meeting_id).await;
    Ok(doc)
}

#[tauri::command]
pub async fn api_kb_update_doc(
    state: tauri::State<'_, AppState>,
    id: String,
    title: String,
    body: String,
) -> Result<MeetingContextDoc, String> {
    log_info!("api_kb_update_doc called for doc id: {}", id);
    let pool = state.db_manager.pool();

    match ContextDocsRepository::update(pool, &id, &title, &body).await {
        Ok(Some(doc)) => {
            KB_CONTEXT_CACHE.invalidate(&doc.meeting_id).await;
            Ok(doc)
        }
        Ok(None) => Err("Context doc not found".to_string()),
        Err(e) => {
            log_error!("Failed to update context doc {}: {}", id, e);
            Err(e.to_string())
        }
    }
}

#[tauri::command]
pub async fn api_kb_delete_doc(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    log_info!("api_kb_delete_doc called for doc id: {}", id);
    let pool = state.db_manager.pool();

    // Fetched up front since `delete` only reports success/failure, not the
    // deleted row, and the cache needs to know which meeting to invalidate.
    let meeting_id = ContextDocsRepository::get(pool, &id)
        .await
        .map_err(|e| e.to_string())?
        .map(|doc| doc.meeting_id);

    match ContextDocsRepository::delete(pool, &id).await {
        Ok(true) => {
            if let Some(meeting_id) = meeting_id {
                KB_CONTEXT_CACHE.invalidate(&meeting_id).await;
            }
            Ok(())
        }
        Ok(false) => Err("Context doc not found".to_string()),
        Err(e) => {
            log_error!("Failed to delete context doc {}: {}", id, e);
            Err(e.to_string())
        }
    }
}

#[tauri::command]
pub async fn api_kb_list_docs(
    state: tauri::State<'_, AppState>,
    meeting_id: String,
) -> Result<Vec<MeetingContextDoc>, String> {
    let pool = state.db_manager.pool();
    ContextDocsRepository::list_for_meeting(pool, &meeting_id)
        .await
        .map_err(|e| {
            log_error!("Failed to list context docs for {}: {}", meeting_id, e);
            e.to_string()
        })
}

/// Answers a question during the meeting using the transcript-so-far, the
/// meeting's context docs, and the model's own general knowledge. Streams the
/// answer through `on_chunk` (for OpenAI-compatible providers) and returns the
/// full answer when done. With `web_search` and an OpenRouter model, the
/// question is answered with live web results (`:online` model suffix).
#[tauri::command]
pub async fn api_ask_meeting_question<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    meeting_id: String,
    question: String,
    transcript_so_far: String,
    model: String,
    model_name: String,
    extra_context: Option<String>,
    web_search: Option<bool>,
    on_chunk: Channel<String>,
) -> Result<AskQuestionResponse, String> {
    log_info!(
        "api_ask_meeting_question called for meeting_id: {} (provider: {}, model: {})",
        meeting_id,
        model,
        model_name
    );
    let pool = state.db_manager.pool();

    // During a live recording the meeting row doesn't exist yet, so the frontend
    // passes its draft context docs via extra_context; saved meetings use the DB.
    let mut kb_context = KB_CONTEXT_CACHE
        .get_or_build(pool, &meeting_id)
        .await
        .map_err(|e| e.to_string())?;
    if let Some(extra) = extra_context.filter(|e| !e.trim().is_empty()) {
        if kb_context.is_empty() {
            kb_context = extra;
        } else {
            kb_context = format!("{kb_context}\n\n{extra}");
        }
    }

    if kb_context.len() > MAX_KB_CONTEXT_CHARS {
        let mut idx = MAX_KB_CONTEXT_CHARS;
        while idx > 0 && !kb_context.is_char_boundary(idx) {
            idx -= 1;
        }
        kb_context.truncate(idx);
        kb_context.push_str("\n...[context truncated]");
    }

    let resolved = SummaryService::resolve_provider_config(pool, &model).await?;

    // OpenRouter's ":online" model suffix enables its built-in web search.
    // Other providers have no browsing capability, so the flag is ignored.
    let effective_model = if web_search.unwrap_or(false)
        && resolved.provider == llm_client::LLMProvider::OpenRouter
        && !model_name.ends_with(":online")
    {
        format!("{model_name}:online")
    } else {
        model_name.clone()
    };

    let system_prompt = "You are a live meeting assistant. You have the meeting transcript so far and optional background context documents. Answer the user's question concisely. If the question is about the meeting, ground your answer in the transcript and context. Otherwise answer it directly as a general question using your own knowledge. Only say you don't know if you genuinely cannot answer.";

    let mut user_prompt = String::new();
    if !kb_context.is_empty() {
        user_prompt.push_str("<meeting_context>\n");
        user_prompt.push_str(&kb_context);
        user_prompt.push_str("\n</meeting_context>\n\n");
    }
    user_prompt.push_str("<transcript_so_far>\n");
    user_prompt.push_str(&transcript_so_far);
    user_prompt.push_str("\n</transcript_so_far>\n\n<question>\n");
    user_prompt.push_str(&question);
    user_prompt.push_str("\n</question>");

    let app_data_dir = app.path().app_data_dir().ok();
    let client = reqwest::Client::new();

    // Claude and BuiltInAI have no OpenAI-style SSE stream; answer in one shot.
    let answer = if resolved.provider == llm_client::LLMProvider::Claude
        || resolved.provider == llm_client::LLMProvider::BuiltInAI
    {
        let answer = llm_client::generate_summary(
            &client,
            &resolved.provider,
            &effective_model,
            &resolved.api_key,
            system_prompt,
            &user_prompt,
            resolved.ollama_endpoint.as_deref(),
            resolved.custom_openai_endpoint.as_deref(),
            resolved.custom_openai_max_tokens,
            resolved.custom_openai_temperature,
            resolved.custom_openai_top_p,
            app_data_dir.as_ref(),
            None,
        )
        .await?;
        let _ = on_chunk.send(answer.clone());
        answer
    } else {
        llm_client::stream_chat(
            &client,
            &resolved.provider,
            &effective_model,
            &resolved.api_key,
            system_prompt,
            &user_prompt,
            resolved.ollama_endpoint.as_deref(),
            resolved.custom_openai_endpoint.as_deref(),
            |chunk| {
                let _ = on_chunk.send(chunk);
            },
        )
        .await?
    };

    Ok(AskQuestionResponse { answer })
}
