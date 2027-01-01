package orders

import (
	"context"
	"database/sql"
)

// Store keeps orders in the orders table.
type Store struct{ db *sql.DB }

func NewStore(db *sql.DB) *Store { return &Store{db: db} }

func (s *Store) Save(ctx context.Context, o Order) error {
	_, err := s.db.ExecContext(ctx, "INSERT INTO orders (id, item, count) VALUES ($1, $2, $3)", o.ID, o.Item, o.Count)
	return err
}

func (s *Store) Find(ctx context.Context, id string) (Order, error) {
	o := Order{ID: id}
	err := s.db.QueryRowContext(ctx, "SELECT item, count FROM orders WHERE id = $1", id).Scan(&o.Item, &o.Count)
	return o, err
}
