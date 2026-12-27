# Deploying LiveKit and TURN

With `PROXY=shared`, next to other sites, there is no TURN over TLS and no port 5349. The rest is the same.

LiveKit carries all sound and video. [DEPLOYMENT.md](DEPLOYMENT.md) sets it up together with everything else. This is what lies behind it, and what to know when it runs on a host of its own.

What was checked, on one Linux machine with LiveKit 1.14.1 and nginx 1.29: `infra/livekit/livekit.yaml` starts, and video flows through TURN over UDP and, with UDP blocked, through nginx and TURN over TLS on port 443. It has not run on a public server yet.

## What you need

- A Linux host with a public address. LiveKit needs the network of the host itself (`network_mode: host` in Compose), because Docker is slow at forwarding ten thousand ports. Two dedicated vCPUs are a start for a few dozen people. Video costs bandwidth: everybody receives a stream from everybody they look at.
- Two names for that address: `livekit.example.com` for connecting, `turn.example.com` for TURN.
- A certificate for each. LiveKit reads the one for TURN itself, and only at start, so restart it after each renewal.

The clocks of the API and LiveKit have to agree to within a few seconds, so run NTP on both. LiveKit refuses to void a token if they are more than a minute apart, and somebody who was removed could then come back.

## Ports

| Port | For | Open to |
| --- | --- | --- |
| 443 TCP | Nginx: API, connecting to LiveKit, TURN over TLS | Everybody |
| 50000 to 60000 UDP | Media. The normal way | Everybody |
| 7881 TCP | Media, where UDP is blocked | Everybody |
| 3478 UDP | TURN over UDP | Everybody |
| 30000 to 40000 UDP | TURN reaching the media ports. From LiveKit to itself | Nobody |
| 7880, 5349, 6789 TCP | LiveKit behind nginx, and its metrics | Nobody |

LiveKit listens on every address for 5349, so close it in the firewall.

## Settings

They are in `infra/livekit/livekit.yaml`. What differs from host to host comes from the environment of the container:

| Variable | Value |
| --- | --- |
| `LIVEKIT_KEYS` | `eclipse: <secret>`, with the space |
| `REDIS_PASSWORD` | The password of Redis |
| `LIVEKIT_TURN_DOMAIN` | The name for TURN |
| `LIVEKIT_TURN_CERT`, `LIVEKIT_TURN_KEY` | Paths of the certificate and key for that name |

The API gets `LIVEKIT_URL`, which it hands to clients, and the same key pair as `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`. It calls LiveKit at the same address, unless `LIVEKIT_API_URL` names another.

The desktop app is built with `ECLIPSE_MEDIA_URL`. It connects to no other LiveKit, whatever the API says.

Three settings carry the security of the whole thing. Keep them:

- `room.auto_create: false`. Only the API opens rooms.
- `token_revocation.enabled: true`. Without it somebody who was removed can come back with their old token.
- `webhook`. Without it the API notices only every 30 seconds who came and went.

## Port 443 for both nginx and TURN

LiveKit always sends clients to port 443 for TURN over TLS. Nginx tells the two apart by the name that a connection asks for, without opening it. The `stream` block in `infra/nginx/nginx.conf.template` does that, and adds a line that says who the connection is from.

If TURN has an address of its own, leave nginx out: set `tls_port: 443` and remove `proxy_protocol`.

## Is it working?

1. `docker logs` of LiveKit shows `Starting TURN server` and `starting LiveKit server` with your public address as `nodeIP`. If the address is a private one, set `rtc.node_ip` and `use_external_ip: false`.
2. `openssl s_client -connect turn.example.com:443 -servername turn.example.com` shows the certificate for TURN.
3. Two people on different networks hear each other in a voice channel.
4. The same with one of them on a network that lets only port 443 out. That is what TURN is for.
5. Somebody who closes the app disappears from the channel within seconds. If it takes half a minute, the webhook does not arrive.

## Watching it

`:6789/metrics` speaks Prometheus. Look at packet loss and the number of participants, and at the processor: a node that stays above about 70 % needs help. In the app everybody sees the quality of their own connection.

## Growing

Add nodes that use the same Redis, the same keys and the same settings, each with its own public address and TURN certificate. A room lives on one node, so more nodes mean more rooms, not larger ones. Put a load balancer in front of port 7880 of all of them. Restarting a node ends its rooms. The apps come back by themselves after a few seconds.

To change the secret, set the new pair in LiveKit and the API and restart both. Tickets last one minute, so nobody waits longer than that.
