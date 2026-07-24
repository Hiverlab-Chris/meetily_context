use crate::database::repositories::context_doc::ContextDocsRepository;
use once_cell::sync::Lazy;
use sqlx::SqlitePool;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;

/// In-memory cache of each meeting's built knowledge-base context string
/// (`ContextDocsRepository::build_context_text`), shared by live Q&A and
/// summary generation. No TTL: entries are invalidated explicitly whenever a
/// context doc is created, updated, or deleted, since those code paths are
/// the only way the underlying docs change.
pub struct KbContextCache {
    cache: Arc<RwLock<HashMap<String, String>>>,
}

impl KbContextCache {
    pub fn new() -> Self {
        Self {
            cache: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    /// Returns the meeting's built context text, using the cached value when
    /// present or building (and caching) it fresh from the database otherwise.
    pub async fn get_or_build(
        &self,
        pool: &SqlitePool,
        meeting_id: &str,
    ) -> Result<String, sqlx::Error> {
        {
            let cache = self.cache.read().await;
            if let Some(context) = cache.get(meeting_id) {
                return Ok(context.clone());
            }
        }

        let context = ContextDocsRepository::build_context_text(pool, meeting_id).await?;

        let mut cache = self.cache.write().await;
        cache.insert(meeting_id.to_string(), context.clone());
        Ok(context)
    }

    /// Drops the cached context for a meeting. Call after any context doc mutation.
    pub async fn invalidate(&self, meeting_id: &str) {
        let mut cache = self.cache.write().await;
        cache.remove(meeting_id);
    }
}

pub static KB_CONTEXT_CACHE: Lazy<KbContextCache> = Lazy::new(KbContextCache::new);
