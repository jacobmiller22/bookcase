resource "cloudflare_d1_database" "bookcase_prod" {
  account_id            = var.account_id
  name                  = "bookcase-prod"
  primary_location_hint = var.primary_location_hint

  lifecycle {
    prevent_destroy = true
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
