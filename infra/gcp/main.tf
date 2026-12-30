resource "google_project" "bookcase" {
  name            = var.project_name
  project_id      = var.project_id
  deletion_policy = "PREVENT"

  labels = {
    app        = "bookcase"
    managed_by = "terraform"
  }
}
