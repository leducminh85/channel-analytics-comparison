-- Lets the worker load video embeddings into memory on start (tag matching reads them all).
CREATE EXTENSION IF NOT EXISTS pg_prewarm;
