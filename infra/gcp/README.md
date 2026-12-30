# Bookcase Google Cloud Infrastructure (`infra/gcp`)

Terraform configuration for the `bookcase` Google Cloud project used for Google Sign-In OAuth.

## Prerequisites

- [Terraform](https://developer.hashicorp.com/terraform/install) `>= 1.6.0`
- Google Cloud SDK (`gcloud`) authenticated via Application Default Credentials as `jacob2k2miller@gmail.com`:

  ```bash
  gcloud auth application-default login
  ```

## Usage

Run from `infra/gcp/`:

```bash
terraform init
terraform plan
terraform apply
terraform output
```

### Git Worktrees & Local State

`terraform.tfstate` is gitignored so local state files are never committed. If you run Terraform from a new checkout or Git worktree where `terraform.tfstate` is not present, import the existing project before running `plan` or `apply`:

```bash
terraform import google_project.bookcase bookcase-jacobmiller22
```

(If you later want shared state across worktrees or machines, migrate to a remote backend such as Cloudflare R2 via the `s3` backend.)

## One-Time Google Auth Platform Console Setup

Google does **not** expose a public Terraform, OpenTofu, Pulumi, or `gcloud` API to create a consumer **External OAuth Consent Screen** or **Web Application OAuth 2.0 Client ID** (the legacy `google_iap_brand` / `google_iap_client` APIs were shut down).

After `terraform apply`, run `terraform output` and use the printed URLs and values:

1. **Branding & Audience (`google_auth_platform_branding_url` / `google_auth_platform_audience_url`)**:
   - Set **App name** (e.g., `Bookcase`), **User support email**, and **Developer contact email**.
   - Set **User Type** / **Audience** to **External**.
   - Scopes used: `openid`, `profile`, `email` (standard non-sensitive scopes; no Google verification review required).
2. **Create Web Application Client (`google_auth_platform_clients_url`)**:
   - **Application type**: `Web application`
   - **Authorized JavaScript origins**: copy `authorized_javascript_origins` from `terraform output`
   - **Authorized redirect URIs**: copy `authorized_redirect_uris` from `terraform output` (all ending in `/api/auth/google/callback`)
3. **Wire Secrets into Bookcase**:
   - Local OAuth credentials live in gitignored `.env.local` (`GOOGLE_BOOKCASE_PWA_CLIENT_ID` and `GOOGLE_BOOKCASE_PWA_CLIENT_SECRET`), which Worktrunk automatically copies into new worktrees via `.config/wt.toml` and `.worktreeinclude`.
   - Store the generated `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.dev.vars` for local Worker development and as Cloudflare Worker secrets for production.
