# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

What the integration holds:

- the user name and password of the web interface of the switches, stored by
  Gladys in the configuration of the integration (the password in a `secret`
  field), sent only to the switches, in clear as their login page does, and
  never logged. A switch that asks for a new password after a reset never
  receives it: the integration would set it;
- the session cookie each switch returns (recent firmware), in memory only.
  Nothing is written under `/data`.

Network: HTTP requests to the addresses of the switches typed in the
configuration, nothing else (no cloud, no other host). The web interface of
these switches is plain HTTP: anyone able to watch your network can see the
password and the session, as with a browser. With "Allow PoE control" (off by
default), the integration can cut the power of the devices the switch powers.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
and the firmware of the switches.
