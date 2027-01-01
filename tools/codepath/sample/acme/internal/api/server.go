package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"

	"example.com/acme/internal/orders"
)

// Server answers requests for saved orders.
type Server struct{ store *orders.Store }

func NewServer(store *orders.Store) *Server { return &Server{store: store} }

func (s *Server) GetOrder(w http.ResponseWriter, r *http.Request) {
	o, err := s.store.Find(r.Context(), r.PathValue("id"))
	if errors.Is(err, sql.ErrNoRows) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		http.Error(w, "could not read the order", http.StatusInternalServerError)
		return
	}
	writeJSON(w, o)
}

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}
