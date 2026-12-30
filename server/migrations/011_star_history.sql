-- Star history is read newest first, for everyone or for one member.
CREATE INDEX IF NOT EXISTS completions_recent ON completions(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS completions_member_recent ON completions(member_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS completions_once ON completions(resource_id) WHERE period='once';
