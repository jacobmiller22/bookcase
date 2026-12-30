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
