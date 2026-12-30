variable "project_id" {
  type        = string
  default     = "bookcase-jacobmiller22"
  description = "Globally unique Google Cloud project ID for Bookcase."
}

variable "project_name" {
  type        = string
  default     = "bookcase"
  description = "Human-readable Google Cloud project name."
}

variable "app_origin" {
  type        = string
  default     = "https://bookcase.jacobmiller22.com"
  description = "Production Bookcase web origin."
}

variable "local_origins" {
  type        = list(string)
  default     = ["http://localhost:5173", "https://localhost:5173"]
  description = "Local Vite development origins."
}
