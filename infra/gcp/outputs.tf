output "project_id" {
  description = "Google Cloud project ID."
  value       = google_project.bookcase.project_id
}

output "project_number" {
  description = "Google Cloud project number."
  value       = google_project.bookcase.number
}

output "google_auth_platform_overview_url" {
  description = "Direct link to Google Auth Platform Overview in Google Cloud Console."
  value       = "https://console.cloud.google.com/auth/overview?project=${google_project.bookcase.project_id}"
}

output "google_auth_platform_branding_url" {
  description = "Direct link to Google Auth Platform Branding in Google Cloud Console."
  value       = "https://console.cloud.google.com/auth/branding?project=${google_project.bookcase.project_id}"
}

output "google_auth_platform_audience_url" {
  description = "Direct link to Google Auth Platform Audience (External user type) in Google Cloud Console."
  value       = "https://console.cloud.google.com/auth/audience?project=${google_project.bookcase.project_id}"
}

output "google_auth_platform_clients_url" {
  description = "Direct link to create an OAuth 2.0 Client in Google Cloud Console."
  value       = "https://console.cloud.google.com/auth/clients/create?project=${google_project.bookcase.project_id}"
}

output "authorized_javascript_origins" {
  description = "Authorized JavaScript origins to configure on the Web Application OAuth client."
  value       = concat([var.app_origin], var.local_origins)
}

output "authorized_redirect_uris" {
  description = "Authorized redirect URIs to configure on the Web Application OAuth client."
  value       = [for origin in concat([var.app_origin], var.local_origins) : "${origin}/api/auth/google/callback"]
}

output "oauth_scopes" {
  description = "OAuth/OIDC scopes requested by Bookcase."
  value       = ["openid", "profile", "email"]
}
