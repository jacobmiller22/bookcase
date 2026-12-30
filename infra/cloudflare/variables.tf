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
