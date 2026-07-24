/// Knowledge base module - per-meeting context documents
///
/// Users attach context docs (glossary, roster, project background) to a meeting.
/// The docs ground the final summary (merged into the `<user_context>` block in
/// `summary::service`) and power live in-meeting Q&A.
pub mod cache;
pub mod commands;
