import type { Library } from '../domain/models';

export interface LibraryRepositoryPort {
  load(ownerId: string): Library | null;
  save(library: Library): void;
  exportJson(library: Library): string;
  parseImportJson(json: string): Library;
}
