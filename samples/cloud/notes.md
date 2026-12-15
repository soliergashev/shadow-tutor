# Docker basics (synthetic study notes for Alex)

## IMG-01: One image can start many containers
An image is a read-only template. Running `docker run` on the same image several
times starts several independent containers. Each container gets its own thin
writable layer on top of the shared image layers, so changing files in one
container does not change the image or the other containers.

## VOL-01: What happens to files when a container is removed
Files written inside a container live in its writable layer. `docker rm` deletes
that layer, so those files are gone. To keep data after removal, write it to a
volume (`docker volume create`, `-v name:/path`) or a bind mount; volumes outlive
the containers that use them.
