import { Music2 } from "lucide-react";

import {
  GlassButtonGroup,
  GlassButtonGroupItem,
} from "@/components/liquid-glass";

export const spotifyPlaylistUrl =
  "https://open.spotify.com/playlist/3JOiQD0xGqncwpyv6BN8mj";

export function SpotifyPlaylistButton({ className = "" }: { className?: string }) {
  return (
    <GlassButtonGroup
      aria-label="Playlist actions"
      material="tinted"
      className={`bg-primary text-primary-foreground ${className}`}
    >
      <GlassButtonGroupItem
        reveal=" Open Spotify playlist"
        onClick={() =>
          window.open(spotifyPlaylistUrl, "_blank", "noopener,noreferrer")
        }
      >
        <Music2 aria-hidden="true" />
      </GlassButtonGroupItem>
    </GlassButtonGroup>
  );
}
