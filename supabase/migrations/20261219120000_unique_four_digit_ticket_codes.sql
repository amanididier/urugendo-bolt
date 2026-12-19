-- New passenger tickets use a four-digit numeric code.
-- Keep historical alphanumeric codes intact while preventing collisions
-- among the new four-digit short codes.
create unique index if not exists bookings_short_code_unique_four_digit_idx
on public.bookings (short_code)
where short_code ~ '^[0-9]{4}$';
