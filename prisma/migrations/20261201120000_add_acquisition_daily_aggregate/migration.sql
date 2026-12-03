-- CreateTable
CREATE TABLE "AcquisitionDailyAggregate" (
    "date" DATE NOT NULL,
    "source" VARCHAR(64) NOT NULL,
    "medium" VARCHAR(64) NOT NULL,
    "campaign" VARCHAR(128) NOT NULL,
    "content" VARCHAR(128) NOT NULL,
    "term" VARCHAR(128) NOT NULL,
    "landingPath" VARCHAR(128) NOT NULL,
    "requestCount" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "AcquisitionDailyAggregate_pkey"
        PRIMARY KEY (
            "date",
            "source",
            "medium",
            "campaign",
            "content",
            "term",
            "landingPath"
        ),

    CONSTRAINT "AcquisitionDailyAggregate_requestCount_check"
        CHECK ("requestCount" >= 0)
);

-- Keep the new internal analytics table inaccessible
-- to Supabase client-facing API roles when present.
DO $$
DECLARE
    role_name TEXT;
BEGIN
    FOREACH role_name IN ARRAY ARRAY[
        'anon',
        'authenticated',
        'authenticator',
        'service_role'
    ]
    LOOP
        IF EXISTS (
            SELECT 1
            FROM pg_roles
            WHERE rolname = role_name
        ) THEN
            EXECUTE format(
                'REVOKE ALL PRIVILEGES ON TABLE public."AcquisitionDailyAggregate" FROM %I',
                role_name
            );
        END IF;
    END LOOP;
END
$$;

REVOKE ALL PRIVILEGES
ON TABLE public."AcquisitionDailyAggregate"
FROM PUBLIC;
