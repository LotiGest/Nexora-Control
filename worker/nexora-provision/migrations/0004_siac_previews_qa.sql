-- Private Nexora QA journal. Each commercial revision has one recoverable preview.
CREATE TABLE siac_plan_previews (
 contract_id TEXT NOT NULL,
 revision TEXT NOT NULL CHECK(length(revision)=64),
 requested_by TEXT NOT NULL,
 plan_json TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(contract_id,revision)
) STRICT;
