variable "account_id" {
  type        = string
  default     = "6290c7cd5d9834b6f16e06b4ed67e663"
  description = "Cloudflare Account ID for Bookcase."
}

variable "primary_location_hint" {
  type        = string
  default     = "enam"
  description = "D1 primary location hint for the production bookcase-prod database."
}

variable "zone_name" {
  type        = string
  default     = "jacobmiller22.com"
  description = "Primary Cloudflare DNS zone hosting bookcase.jacobmiller22.com."
}

variable "covers_bucket_name" {
  type        = string
  default     = "bookcase-covers"
  description = "Shared R2 bucket storing canonical cached book cover images."
}

variable "covers_custom_domain" {
  type        = string
  default     = "covers.bookcase.jacobmiller22.com"
  description = "Public CDN custom domain attached to the shared R2 covers bucket."
}

variable "enable_covers_slim_copy" {
  type        = bool
  default     = false
  description = "Set true temporarily to provision an ephemeral slim-copy R2 bucket for mutation testing."
}
