CREATE TABLE calls (seat INTEGER NOT NULL CHECK(seat BETWEEN 1 AND 10), kind TEXT NOT NULL CHECK(kind IN ('Waiter','Bill')), placed INTEGER NOT NULL, done INTEGER, PRIMARY KEY(seat,kind));
