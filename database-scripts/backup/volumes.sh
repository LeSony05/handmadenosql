#!/usr/bin/env bash
set -euo pipefail
umask 077

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
project=handmade-nosql
compose=(docker compose --project-name "$project")
volumes=(mongodb_data redis_data cassandra_data neo4j_data)
helper=mongo:8.0

if [[ $# != 2 || ( $1 != backup && $1 != restore ) ]]; then
  echo "Usage: bash $0 {backup|restore} /absolute/path/to/snapshot" >&2
  exit 2
fi
mode=$1
snapshot=$2
if [[ $snapshot != /* || $snapshot == / ]]; then
  echo "Use an absolute snapshot directory path." >&2
  exit 2
fi
docker info --format '{{.ServerVersion}}' >/dev/null

if [[ $mode == backup ]]; then
  for volume in "${volumes[@]}"; do
    docker volume inspect "${project}_${volume}" >/dev/null
  done
  mkdir -m 700 -- "$snapshot"
  running=$("${compose[@]}" ps --status running --services mongodb redis cassandra neo4j)
  resume_running() {
    if [[ -n $running ]]; then
      while IFS= read -r service; do
        "${compose[@]}" start "$service" || return
      done <<< "$running"
    fi
  }
  trap resume_running EXIT
  "${compose[@]}" stop --timeout 120 mongodb redis cassandra neo4j
  for volume in "${volumes[@]}"; do
    docker run --rm --network none \
      --mount "type=volume,src=${project}_${volume},dst=/snapshot,readonly,volume-nocopy" \
      --entrypoint tar "$helper" -C /snapshot -czf - . > "$snapshot/$volume.tar.gz"
    tar -tzf "$snapshot/$volume.tar.gz" >/dev/null
  done
  touch "$snapshot/COMPLETE"
  trap - EXIT
  resume_running
else
  if [[ ! -f $snapshot/COMPLETE ]]; then
    echo "Snapshot is missing its completion marker." >&2
    exit 1
  fi
  for volume in "${volumes[@]}"; do
    if docker volume inspect "${project}_${volume}" >/dev/null 2>&1; then
      echo "Restore requires a fresh Docker environment. Existing volume: ${project}_${volume}" >&2
      exit 1
    fi
    tar -tzf "$snapshot/$volume.tar.gz" >/dev/null
  done
  for volume in "${volumes[@]}"; do
    docker volume create --label "com.docker.compose.project=$project" \
      --label "com.docker.compose.volume=$volume" "${project}_${volume}" >/dev/null
    docker run --rm -i --network none \
      --mount "type=volume,src=${project}_${volume},dst=/snapshot,volume-nocopy" \
      --entrypoint tar "$helper" -C /snapshot -xzf - < "$snapshot/$volume.tar.gz"
  done
  echo "Volumes restored. Verify your .env, then run docker compose up -d."
fi
