-- Creates the initial tenant database alongside restaurant_control on fresh Docker boot.
-- PostgreSQL requires lowercase snake_case unquoted identifiers.
SELECT 'CREATE DATABASE restaurant_shabankyo'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'restaurant_shabankyo')\gexec
