-- Count a document only once it is really inserted: touch_row skips a retried insert whose op id
-- was already claimed, and a BEFORE trigger named before it would still have counted the retry.
-- A genuine insert over the limit still raises here and rolls back.
drop trigger count_document on public.documents;
create trigger count_document after insert on public.documents
  for each row execute function app.count_document();

revoke execute on all functions in schema app from public, anon;
