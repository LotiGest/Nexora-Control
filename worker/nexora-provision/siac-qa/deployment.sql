CREATE TABLE siac_qa_deployment (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 owner TEXT NOT NULL, worker TEXT NOT NULL, database_name TEXT NOT NULL,
 bucket TEXT NOT NULL, origin TEXT NOT NULL, release_sha TEXT NOT NULL,
 license_version INTEGER NOT NULL, contract_version INTEGER NOT NULL,
 marker TEXT NOT NULL CHECK(length(marker)=32)
) STRICT;
