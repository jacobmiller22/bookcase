output "d1_prod_id" {
  description = "Production D1 database UUID (bookcase-prod)."
  value       = cloudflare_d1_database.bookcase_prod.id
}

output "d1_prod_name" {
  description = "Production D1 database name."
  value       = cloudflare_d1_database.bookcase_prod.name
}

output "d1_preview_id" {
  description = "Preview D1 database UUID (bookcase-preview)."
  value       = cloudflare_d1_database.bookcase_preview.id
}

output "d1_preview_name" {
  description = "Preview D1 database name."
  value       = cloudflare_d1_database.bookcase_preview.name
}

output "kv_prod_id" {
  description = "Production Workers KV namespace ID (bookcase-prod)."
  value       = cloudflare_workers_kv_namespace.bookcase_prod.id
}

output "kv_preview_id" {
  description = "Preview Workers KV namespace ID (bookcase-preview)."
  value       = cloudflare_workers_kv_namespace.bookcase_preview.id
}

output "r2_covers_bucket_name" {
  description = "Shared R2 bucket name for canonical book cover caching."
  value       = cloudflare_r2_bucket.bookcase_covers.name
}

output "r2_covers_custom_domain" {
  description = "Public CDN custom domain attached to the shared R2 covers bucket."
  value       = cloudflare_r2_custom_domain.bookcase_covers.domain
}

output "r2_covers_slim_bucket_name" {
  description = "Ephemeral slim-copy R2 bucket name when enable_covers_slim_copy is true."
  value       = var.enable_covers_slim_copy ? cloudflare_r2_bucket.bookcase_covers_slim[0].name : null
}
