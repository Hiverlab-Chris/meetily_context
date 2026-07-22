// src/database/repositories/context_doc.rs

use crate::database::models::MeetingContextDoc;
use chrono::Utc;
use sqlx::SqlitePool;

pub struct ContextDocsRepository;

impl ContextDocsRepository {
    pub async fn create(
        pool: &SqlitePool,
        id: &str,
        meeting_id: &str,
        title: &str,
        body: &str,
        source_type: &str,
    ) -> Result<MeetingContextDoc, sqlx::Error> {
        let now = Utc::now();
        sqlx::query(
            r#"
            INSERT INTO meeting_context_docs (id, meeting_id, title, body, source_type, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            "#,
        )
        .bind(id)
        .bind(meeting_id)
        .bind(title)
        .bind(body)
        .bind(source_type)
        .bind(now)
        .bind(now)
        .execute(pool)
        .await?;

        Ok(MeetingContextDoc {
            id: id.to_string(),
            meeting_id: meeting_id.to_string(),
            title: title.to_string(),
            body: body.to_string(),
            source_type: source_type.to_string(),
            created_at: now,
            updated_at: now,
        })
    }

    pub async fn update(
        pool: &SqlitePool,
        id: &str,
        title: &str,
        body: &str,
    ) -> Result<Option<MeetingContextDoc>, sqlx::Error> {
        let now = Utc::now();
        let result = sqlx::query(
            r#"
            UPDATE meeting_context_docs
            SET title = ?, body = ?, updated_at = ?
            WHERE id = ?
            "#,
        )
        .bind(title)
        .bind(body)
        .bind(now)
        .bind(id)
        .execute(pool)
        .await?;

        if result.rows_affected() == 0 {
            return Ok(None);
        }

        Self::get(pool, id).await
    }

    pub async fn delete(pool: &SqlitePool, id: &str) -> Result<bool, sqlx::Error> {
        let result = sqlx::query("DELETE FROM meeting_context_docs WHERE id = ?")
            .bind(id)
            .execute(pool)
            .await?;
        Ok(result.rows_affected() > 0)
    }

    pub async fn get(pool: &SqlitePool, id: &str) -> Result<Option<MeetingContextDoc>, sqlx::Error> {
        sqlx::query_as::<_, MeetingContextDoc>(
            "SELECT id, meeting_id, title, body, source_type, created_at, updated_at FROM meeting_context_docs WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(pool)
        .await
    }

    pub async fn list_for_meeting(
        pool: &SqlitePool,
        meeting_id: &str,
    ) -> Result<Vec<MeetingContextDoc>, sqlx::Error> {
        sqlx::query_as::<_, MeetingContextDoc>(
            r#"
            SELECT id, meeting_id, title, body, source_type, created_at, updated_at
            FROM meeting_context_docs
            WHERE meeting_id = ?
            ORDER BY created_at ASC
            "#,
        )
        .bind(meeting_id)
        .fetch_all(pool)
        .await
    }

    /// Formats all docs for a meeting into a single context string for LLM prompts.
    /// Returns an empty string when the meeting has no docs.
    pub async fn build_context_text(
        pool: &SqlitePool,
        meeting_id: &str,
    ) -> Result<String, sqlx::Error> {
        let docs = Self::list_for_meeting(pool, meeting_id).await?;
        Ok(docs
            .iter()
            .map(|d| format!("### {}\n{}", d.title, d.body))
            .collect::<Vec<_>>()
            .join("\n\n"))
    }
}
