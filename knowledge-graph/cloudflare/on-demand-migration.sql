-- Completed companies now wait for the user's Research now request, rather than a weekly cycle.
UPDATE research_jobs SET next_due='9999-12-31T23:59:59.999Z'
WHERE status IN ('complete','blocked') AND error NOT LIKE 'AI enrichment%';
