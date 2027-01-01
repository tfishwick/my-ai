package orders

import "context"

// Worker moves orders from a source to the store.
type Worker struct {
	store *Store
	seen  int
}

func NewWorker(store *Store) *Worker { return &Worker{store: store} }

func (w *Worker) Run(ctx context.Context, source *Source) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	jobs, failed := make(chan Order, 64), make(chan error, 1)
	go func() { failed <- w.startReading(ctx, source, jobs) }()
	if err := w.saveOrders(ctx, jobs); err != nil {
		return err
	}
	return <-failed
}

func (w *Worker) startReading(ctx context.Context, source *Source, jobs chan<- Order) error {
	defer close(jobs)
	return readOrders(source, w.noteOrder, func(o Order) error {
		select {
		case jobs <- o:
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	})
}

func readOrders(source *Source, note func(Order), send func(Order) error) error {
	for source.Next() {
		o := source.Order()
		note(o)
		if err := send(o); err != nil {
			return err
		}
	}
	return source.Err()
}

func (w *Worker) noteOrder(Order) {
	w.seen++
}

func (w *Worker) saveOrders(ctx context.Context, jobs <-chan Order) error {
	for o := range jobs {
		if err := w.store.Save(ctx, o); err != nil {
			return err
		}
	}
	return nil
}
