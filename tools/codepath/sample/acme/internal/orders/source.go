package orders

import (
	"encoding/json"
	"errors"
	"io"
)

type Order struct {
	ID    string `json:"id"`
	Item  string `json:"item"`
	Count int    `json:"count"`
}

// Source reads one JSON order after another.
type Source struct {
	in   *json.Decoder
	next Order
	err  error
}

func NewSource(r io.Reader) *Source { return &Source{in: json.NewDecoder(r)} }

func (s *Source) Next() bool {
	s.next = Order{}
	s.err = s.in.Decode(&s.next)
	return s.err == nil
}

func (s *Source) Order() Order { return s.next }

func (s *Source) Err() error {
	if errors.Is(s.err, io.EOF) {
		return nil
	}
	return s.err
}
