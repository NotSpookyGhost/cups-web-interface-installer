//go:build portable

package api

// No management handlers are registered in the portable binary.
func (s *Server) registerManagementRoutes() {}
