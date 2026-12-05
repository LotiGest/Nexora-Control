-- Apply only inside the fictitious SIAC installation's own D1.
CREATE TABLE siac_initial_invite(
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 owner TEXT NOT NULL,
 username TEXT NOT NULL,
 name TEXT NOT NULL,
 digest TEXT NOT NULL,
 expires INTEGER NOT NULL,
 consumed INTEGER
) STRICT;
