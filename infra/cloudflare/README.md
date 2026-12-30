# Bookcase Cloudflare Infrastructure (`infra/cloudflare`)

Terraform configuration for Bookcase's Cloudflare D1 databases (`bookcase-prod`, `bookcase-preview`), Workers KV namespaces (`bookcase-prod`, `bookcase-preview`), and shared R2 cover cache (`bookcase-covers` + `covers.bookcase.jacobmiller22.com`) using `cloudflare/cloudflare` v5 (`~> 5.0`).

## Prerequisites

- [Terraform](https://developer.hashicorp.com/terraform/install) `>= 1.6.0`
- `CLOUDFLARE_API_TOKEN` exported in your shell (or sourced from gitignored `.env.local`) with:
  - **Account → D1: Edit**
  - **Account → Workers KV Storage: Edit**
  - **Account → Workers R2 Storage: Edit**
  - **Zone → Zone: Read**
  - **Zone → DNS: Edit**

## Usage

Run from `infra/cloudflare/`:

```bash
set -a && source ../../.env.local && set +a
terraform init
terraform plan
terraform apply
terraform output
```

### Git Worktrees & Local State

`terraform.tfstate` is gitignored so local state files are never committed. If you run Terraform from a new checkout or Git worktree where `terraform.tfstate` is not present, import the existing resources before running `plan` or `apply`:

```bash
terraform import cloudflare_d1_database.bookcase_preview 6290c7cd5d9834b6f16e06b4ed67e663/a26b9591-98ff-431c-9223-9a1d28492c5b
terraform import cloudflare_workers_kv_namespace.bookcase_preview 6290c7cd5d9834b6f16e06b4ed67e663/6712b26d6a35491daef530ec8a513bf5
terraform import cloudflare_d1_database.bookcase_prod 6290c7cd5d9834b6f16e06b4ed67e663/8edbdf22-c9ef-4b0a-a38f-8448b554c592
terraform import cloudflare_workers_kv_namespace.bookcase_prod 6290c7cd5d9834b6f16e06b4ed67e663/ea80dc4002134094abe71e6812124f42
terraform import cloudflare_r2_bucket.bookcase_covers 6290c7cd5d9834b6f16e06b4ed67e663/bookcase-covers/default
terraform import cloudflare_r2_custom_domain.bookcase_covers 6290c7cd5d9834b6f16e06b4ed67e663/bookcase-covers/covers.bookcase.jacobmiller22.com
terraform import cloudflare_r2_bucket_cors.bookcase_covers 6290c7cd5d9834b6f16e06b4ed67e663/bookcase-covers
```

### Slim-Copy R2 Mutation Testing Workflow

To safely test destructive R2 migrations or re-encoding scripts without touching `bookcase-covers`:

```bash
# 1. Provision ephemeral slim-copy bucket (auto-expires objects after 7 days)
terraform apply -var="enable_covers_slim_copy=true"

# 2. Seed a small sample (default 25 objects) from bookcase-covers -> bookcase-covers-slim
pnpm run r2:slim-copy --limit 25

# 3. Run mutation/migration tests against bookcase-covers-slim, then tear down
terraform apply -var="enable_covers_slim_copy=false"
```

## Post-Provisioning Steps

1. **Apply D1 Migrations to `bookcase-prod`**:
   ```bash
   npx cf d1 migrations apply 8edbdf22-c9ef-4b0a-a38f-8448b554c592 --dir migrations
   ```
2. **Sync `cloudflare.config.ts`**:
   Ensure the non-preview (`!allowDevAuth`) branch of `cloudflare.config.ts` passes both `{ id, name: 'bookcase-prod' }` to `bindings.d1(...)` and `{ id }` to `bindings.kv(...)`, and `COVERS: bindings.r2({ name: 'bookcase-covers' })` is bound.
3. **Wire Production Google OAuth Secrets**:
   Push `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from gitignored `.env.local` to the `bookcase` Worker via `cf workers secrets update` (never commit or print secrets).
