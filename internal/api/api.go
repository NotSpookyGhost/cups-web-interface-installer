package api

import (
	"encoding/json"
	"github.com/PaperCutSoftware/cups-web-interface/internal/cups"
	"io/fs"
	"log"
	"net/http"
	"strings"
	"sync"
)

// Server handles HTTP requests for CUPS webui.
type Server struct {
	adapter             cups.Adapter
	mux                 *http.ServeMux
	staticFS            fs.FS
	events              *EventBroadcaster
	token               string
	launchAgentDisabled bool
	presets             *presetStore
	portableOnly        bool
	portableDefaultsMu  sync.Mutex

	// peerIsSameUser reports whether a request's connection is owned by the
	// user running the server. Replaced in tests.
	peerIsSameUser func(*http.Request) bool
}

// NewServer creates a new API server with optional sessionToken.
func NewServer(adapter cups.Adapter, staticFS fs.FS, sessionToken ...string) *Server {
	var token string
	if len(sessionToken) > 0 && sessionToken[0] != "" {
		token = sessionToken[0]
	} else {
		token = GenerateSessionToken()
	}

	s := &Server{
		adapter:  adapter,
		mux:      http.NewServeMux(),
		staticFS: staticFS,
		events:   NewEventBroadcaster(),
		token:    token,

		peerIsSameUser: connectionIsSameUser,
	}
	s.registerRoutes()
	return s
}

// DisableLaunchAgent is called before serving an on-demand desktop session.
// That private session also requires its launch token, even for same-user peers.
func (s *Server) DisableLaunchAgent() {
	s.launchAgentDisabled = true
	s.peerIsSameUser = nil
}

// Handler returns the HTTP handler with security middleware applied.
func (s *Server) Handler() http.Handler {
	return s.securityMiddleware(s.mux)
}

func (s *Server) registerRoutes() {
	// Authentication
	s.mux.HandleFunc("GET /api/v1/auth/status", s.handleAuthStatus)
	s.mux.HandleFunc("POST /api/v1/auth/session", s.handleAuthSession)

	// Common printer defaults and preset routes.
	s.mux.HandleFunc("GET /api/v1/presets", s.handleListPresets)
	s.mux.HandleFunc("POST /api/v1/presets/import", s.handleImportPreset)
	s.mux.HandleFunc("GET /api/v1/printers/{name}/builtin-presets", s.handleListBuiltinPresets)
	s.mux.HandleFunc("POST /api/v1/printers/{name}/builtin-presets/{preset}/apply", s.handleApplyBuiltinPreset)
	s.mux.HandleFunc("POST /api/v1/printers/{name}/presets", s.handleCreatePreset)
	s.mux.HandleFunc("DELETE /api/v1/presets/{preset}", s.handleDeletePreset)
	s.mux.HandleFunc("POST /api/v1/printers/{name}/presets/{preset}/apply", s.handleApplyPreset)
	s.mux.HandleFunc("GET /api/v1/printers", s.handleGetPrinters)
	s.mux.HandleFunc("POST /api/v1/printers/{name}/test-page", s.handlePrintTestPage)
	s.mux.HandleFunc("GET /api/v1/printers/{name}/options", s.handleGetPrinterOptions)
	s.mux.HandleFunc("PUT /api/v1/printers/{name}/options", s.handleSetPrinterOptions)
	s.registerManagementRoutes()

	// Static assets and SPA fallback
	if s.staticFS != nil {
		fileServer := http.FileServer(http.FS(s.staticFS))
		s.mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			// If request path is an API endpoint, do not serve SPA
			if strings.HasPrefix(r.URL.Path, "/api/") {
				http.NotFound(w, r)
				return
			}

			path := strings.TrimPrefix(r.URL.Path, "/")
			if path == "" {
				path = "index.html"
			}

			// Check if file exists in embedded staticFS
			f, err := s.staticFS.Open(path)
			if err == nil {
				_ = f.Close()
				fileServer.ServeHTTP(w, r)
				return
			}

			// Fallback to index.html for client-side routing
			indexFile, err := s.staticFS.Open("index.html")
			if err == nil {
				_ = indexFile.Close()
				r.URL.Path = "/index.html"
				fileServer.ServeHTTP(w, r)
				return
			}

			http.NotFound(w, r)
		})
	}
}

// Helper JSON responses
func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(data); err != nil {
		log.Printf("error encoding response json: %v", err)
	}
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{
		"error": message,
	})
}
