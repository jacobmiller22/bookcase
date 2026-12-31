import React, { useState } from 'react';
import { Globe, Lock } from 'lucide-react';
import {
  CLUB_DESCRIPTION_MAX_LENGTH,
  CLUB_NAME_MAX_LENGTH,
  slugifyClubName,
  validateClubDescription,
  validateClubName,
  type BookClubDetail,
  type ClubVisibility,
} from '../../domain/bookClubs';
import { useBookClubsService } from '../../composition/AppContext';
import { BottomSheet } from './BottomSheet';

interface CreateBookClubSheetProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly onCreated?: (club: BookClubDetail) => void;
}

export const CreateBookClubSheet: React.FC<CreateBookClubSheetProps> = ({
  isOpen,
  onClose,
  onCreated,
}) => {
  const bookClubsService = useBookClubsService();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<ClubVisibility>('public');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const slugPreview = slugifyClubName(name);

  const handleClose = () => {
    if (isSubmitting) return;
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const nameRes = validateClubName(name);
    if (!nameRes.ok) {
      setError(nameRes.error);
      return;
    }
    const descRes = validateClubDescription(description);
    if (!descRes.ok) {
      setError(descRes.error);
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      const club = await bookClubsService.createClub({
        name: nameRes.value,
        description: descRes.value,
        visibility,
      });
      setName('');
      setDescription('');
      setVisibility('public');
      onCreated?.(club);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to create book club.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={handleClose}
      title="Create Book Club"
      testId="create-club-sheet"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="club-name-input"
            className="type-overline block text-[var(--theme-text-secondary)]"
          >
            Club Name
          </label>
          <input
            id="club-name-input"
            type="text"
            maxLength={CLUB_NAME_MAX_LENGTH}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            placeholder="e.g., Sunday Sci-Fi Readers"
            data-testid="create-club-name-input"
            className="theme-input type-body w-full px-3 py-2.5"
          />
          <p
            className="type-mono truncate text-[var(--theme-text-muted)]"
            data-testid="create-club-slug-preview"
          >
            /clubs/{slugPreview || 'your-club-slug'}
          </p>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="club-description-input"
            className="type-overline block text-[var(--theme-text-secondary)]"
          >
            Description
          </label>
          <textarea
            id="club-description-input"
            rows={3}
            maxLength={CLUB_DESCRIPTION_MAX_LENGTH}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What are you reading together?"
            data-testid="create-club-description-input"
            className="theme-input type-body w-full px-3 py-2.5"
          />
        </div>

        <div className="space-y-1.5">
          <span className="type-overline block text-[var(--theme-text-secondary)]">
            Visibility
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setVisibility('public')}
              data-testid="create-club-visibility-public"
              aria-pressed={visibility === 'public'}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--theme-radius-button)] border px-3 py-2 transition-colors ${
                visibility === 'public'
                  ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-text-primary)]'
                  : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)]'
              }`}
            >
              <Globe className="h-4 w-4" />
              <span className="type-control-sm">Public</span>
            </button>
            <button
              type="button"
              onClick={() => setVisibility('private')}
              data-testid="create-club-visibility-private"
              aria-pressed={visibility === 'private'}
              className={`flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--theme-radius-button)] border px-3 py-2 transition-colors ${
                visibility === 'private'
                  ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-text-primary)]'
                  : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)]'
              }`}
            >
              <Lock className="h-4 w-4" />
              <span className="type-control-sm">Private</span>
            </button>
          </div>
          <p className="type-caption text-[var(--theme-text-muted)]">
            {visibility === 'public'
              ? 'Anyone can discover and join this club.'
              : 'Invite-only via @handle or private invite link.'}
          </p>
        </div>

        {error && (
          <p
            role="alert"
            data-testid="create-club-error"
            className="type-caption rounded-[var(--theme-radius-card)] border border-[var(--theme-danger)]/40 bg-[var(--theme-danger)]/10 px-3 py-2 text-[var(--theme-danger)]"
          >
            {error}
          </p>
        )}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleClose}
            className="theme-button-secondary type-control flex min-h-[44px] flex-1 items-center justify-center px-4"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            data-testid="create-club-submit"
            className="theme-button-primary type-control flex min-h-[44px] flex-1 items-center justify-center px-4 disabled:opacity-50"
          >
            {isSubmitting ? 'Creating…' : 'Create Club'}
          </button>
        </div>
      </form>
    </BottomSheet>
  );
};
