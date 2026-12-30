-- Bookcase Edge Catalog & R2 Cover Cache
-- Shared canonical book metadata (keyed by ISBN-13) + FTS5 title/author search index.

CREATE TABLE catalog_books (
  isbn13 TEXT PRIMARY KEY,
  isbn10 TEXT,
  status TEXT NOT NULL CHECK (status IN ('found', 'not_found')),
  title TEXT,
  authors_json TEXT NOT NULL DEFAULT '[]',
  authors_text TEXT NOT NULL DEFAULT '',
  published_year INTEGER,
  page_count INTEGER,

  cover_r2_key TEXT,
  cover_source_url TEXT,
  cover_content_type TEXT,
  cover_bytes INTEGER,
  cover_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (cover_status IN ('stored', 'missing', 'pending')),

  source TEXT NOT NULL
    CHECK (source IN ('open-library', 'isbn-io', 'google-books', 'merged', 'none')),
  schema_version INTEGER NOT NULL DEFAULT 1,
  fetched_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_catalog_books_isbn10
  ON catalog_books (isbn10) WHERE isbn10 IS NOT NULL;
CREATE INDEX idx_catalog_books_expires
  ON catalog_books (expires_at);

CREATE VIRTUAL TABLE catalog_books_fts USING fts5(
  title,
  authors_text,
  content='catalog_books',
  content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER trg_catalog_books_ai AFTER INSERT ON catalog_books
WHEN NEW.status = 'found' AND NEW.title IS NOT NULL
BEGIN
  INSERT INTO catalog_books_fts(rowid, title, authors_text)
  VALUES (NEW.rowid, NEW.title, NEW.authors_text);
END;

CREATE TRIGGER trg_catalog_books_ad AFTER DELETE ON catalog_books
WHEN OLD.status = 'found' AND OLD.title IS NOT NULL
BEGIN
  INSERT INTO catalog_books_fts(catalog_books_fts, rowid, title, authors_text)
  VALUES ('delete', OLD.rowid, OLD.title, OLD.authors_text);
END;

CREATE TRIGGER trg_catalog_books_au AFTER UPDATE ON catalog_books
BEGIN
  INSERT INTO catalog_books_fts(catalog_books_fts, rowid, title, authors_text)
  SELECT 'delete', OLD.rowid, OLD.title, OLD.authors_text
  WHERE OLD.status = 'found' AND OLD.title IS NOT NULL;

  INSERT INTO catalog_books_fts(rowid, title, authors_text)
  SELECT NEW.rowid, NEW.title, NEW.authors_text
  WHERE NEW.status = 'found' AND NEW.title IS NOT NULL;
END;
