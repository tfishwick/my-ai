// Command api serves saved orders over HTTP. Link a database driver to run it.
package main

import (
	"database/sql"
	"log"
	"net/http"
	"os"

	"example.com/acme/internal/api"
	"example.com/acme/internal/orders"
)

func main() {
	db, err := sql.Open(os.Getenv("DB_DRIVER"), os.Getenv("DB_URL"))
	if err != nil {
		log.Fatal(err)
	}
	server := api.NewServer(orders.NewStore(db))
	http.HandleFunc("GET /orders/{id}", server.GetOrder)
	log.Fatal(http.ListenAndServe("127.0.0.1:8080", nil))
}
