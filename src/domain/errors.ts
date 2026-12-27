export class DomainError extends Error {
  constructor(
    message: string,
    public readonly code: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class InvalidIsbnError extends DomainError {
  constructor(raw: string) {
    super(`Invalid ISBN: "${raw}"`, 'INVALID_ISBN');
  }
}

export class CaseNotFoundError extends DomainError {
  constructor(caseId: string) {
    super(`Case not found: ${caseId}`, 'CASE_NOT_FOUND');
  }
}

export class ShelfNotFoundError extends DomainError {
  constructor(caseId: string, shelfId: string) {
    super(`Shelf not found: ${shelfId} in case ${caseId}`, 'SHELF_NOT_FOUND');
  }
}

export class BookNotFoundError extends DomainError {
  constructor(bookId: string) {
    super(`Book not found: ${bookId}`, 'BOOK_NOT_FOUND');
  }
}

export class InvalidNameError extends DomainError {
  constructor(entity: string) {
    super(`${entity} name cannot be empty`, 'INVALID_NAME');
  }
}

export class InvalidLibrarySnapshotError extends DomainError {
  constructor(reason: string) {
    super(`Invalid library snapshot: ${reason}`, 'INVALID_LIBRARY_SNAPSHOT');
  }
}

export class CannotDeleteDefaultCaseError extends DomainError {
  constructor() {
    super('The default bookcase cannot be deleted', 'CANNOT_DELETE_DEFAULT_CASE');
  }
}

export class InvalidReadingProgressError extends DomainError {
  constructor(reason: string) {
    super(`Invalid reading progress: ${reason}`, 'INVALID_READING_PROGRESS');
  }
}

export class InvalidPageCountError extends DomainError {
  constructor(reason: string) {
    super(`Invalid page count: ${reason}`, 'INVALID_PAGE_COUNT');
  }
}

export class ShelfRequiredError extends DomainError {
  constructor(caseId: string) {
    super(
      `A shelf must be specified when placing a book into shelved bookcase ${caseId}`,
      'SHELF_REQUIRED',
    );
  }
}
