-- Allow full street addresses and landmarks for non-dorm ("Lainnya") delivery locations.
ALTER TABLE users ALTER COLUMN room_detail TYPE VARCHAR(255);
