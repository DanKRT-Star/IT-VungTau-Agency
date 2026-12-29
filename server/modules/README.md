# Modules

Các module mới của hệ thống (portal khách hàng, ticket, chat realtime, ...) đặt tại `server/modules/<ten-module>/` và import qua alias `#modules/*`.
Các module cũ trong `controllers/`, `routes/`, `services/`, `models/` được giữ nguyên và chuyển dần khi phát sinh nhu cầu.
