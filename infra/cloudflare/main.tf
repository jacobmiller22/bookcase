resource "cloudflare_d1_database" "bookcase_prod" {
  account_id            = var.account_id
  name                  = "bookcase-prod"
  primary_location_hint = var.primary_location_hint

  lifecycle {
    prevent_destroy = true
    ignore_changes  = [primary_location_hint]
  }
}

resource "cloudflare_d1_database" "bookcase_preview" {
  account_id = var.account_id
  name       = "bookcase-preview"
}

resource "cloudflare_workers_kv_namespace" "bookcase_prod" {
  account_id = var.account_id
  title      = "bookcase-prod"

  lifecycle {
    prevent_destroy = true
  }
}

resource "cloudflare_workers_kv_namespace" "bookcase_preview" {
  account_id = var.account_id
  title      = "bookcase-preview"
}

data "cloudflare_zones" "primary" {
  name = var.zone_name
}

# Single shared R2 cover cache across prod & preview
resource "cloudflare_r2_bucket" "bookcase_covers" {
  account_id = var.account_id
  name       = var.covers_bucket_name
  location   = var.primary_location_hint

  lifecycle {
    prevent_destroy = true
  }
}

# Direct CDN custom domain -> zero Worker requests & zero R2 Class B reads on CDN hit
resource "cloudflare_r2_custom_domain" "bookcase_covers" {
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.bookcase_covers.name
  domain      = var.covers_custom_domain
  zone_id     = data.cloudflare_zones.primary.result[0].id
  enabled     = true
  min_tls     = "1.2"
}

# Public read-only CORS (* avoids Vary: Origin CDN fragmentation across prod, *.workers.dev, and localhost)
resource "cloudflare_r2_bucket_cors" "bookcase_covers" {
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.bookcase_covers.name

  rules = [
    {
      id = "public-read-covers"
      allowed = {
        methods = ["GET", "HEAD"]
        origins = ["*"]
        headers = ["*"]
      }
      expose_headers  = ["Content-Type", "Content-Length", "ETag"]
      max_age_seconds = 86400
    }
  ]
}

# Opt-in ephemeral slim-copy bucket for testing destructive R2 mutations/migrations
resource "cloudflare_r2_bucket" "bookcase_covers_slim" {
  count      = var.enable_covers_slim_copy ? 1 : 0
  account_id = var.account_id
  name       = "${var.covers_bucket_name}-slim"
  location   = var.primary_location_hint
}

resource "cloudflare_r2_bucket_lifecycle" "bookcase_covers_slim" {
  count       = var.enable_covers_slim_copy ? 1 : 0
  account_id  = var.account_id
  bucket_name = cloudflare_r2_bucket.bookcase_covers_slim[0].name

  rules = [
    {
      id      = "expire-slim-test-copy"
      enabled = true
      conditions = {
        prefix = ""
      }
      delete_objects_transition = {
        condition = {
          max_age = 604800
          type    = "Age"
        }
      }
    }
  ]
}
