// Command worker reads orders from standard input and saves them. Link a database driver to run it.
package main

import (
	"context"
	"database/sql"
	"log"
	"os"

	"example.com/acme/internal/orders"
)

func main() {
	db, err := sql.Open(os.Getenv("DB_DRIVER"), os.Getenv("DB_URL"))
	if err != nil {
		log.Fatal(err)
	}
	worker := orders.NewWorker(orders.NewStore(db))
	if err := worker.Run(context.Background(), orders.NewSource(os.Stdin)); err != nil {
		log.Fatal(err)
	}
}
