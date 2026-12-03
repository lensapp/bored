import * as jwt from "jsonwebtoken";
import { IncomingMessage } from "http";
import { TunnelServer } from "./server";

export type ClientTokenData = {
  sub: string;
  aud: string;
  clusterId: string;
};

export type AgentTokenData = {
  sub: string;
  aud: string;
};

export function parseAuthorization(authHeader?: string) {
  if (!authHeader) {
    return null;
  }

  const authorization = authHeader.split(" ");

  if (authorization.length !== 2) {
    return null;
  }

  return {
    type: authorization[0].toLowerCase(),
    token: authorization[1]
  };
}

export const clientAuthProtocolPrefix = "bored-auth.";

export function clientSocketAuthorization(req: IncomingMessage) {
  const header = req.headers.authorization;

  // A malformed Bearer header must fail rather than fall back to another token.
  if (header && /^bearer(?:\s|$)/i.test(header)) {
    return parseAuthorization(header) || { type: "bearer", token: "" };
  }

  const protocols = req.headers["sec-websocket-protocol"]?.split(",").map(protocol => protocol.trim()) || [];
  const credentials = protocols.filter(protocol => protocol.startsWith(clientAuthProtocolPrefix));

  if (!protocols.includes("bored") || credentials.length !== 1) {
    return parseAuthorization(header);
  }

  return { type: "bearer", token: credentials[0].slice(clientAuthProtocolPrefix.length) };
}

function verifyToken(token: string, server: TunnelServer) {
  const kid = jwt.decode(token, { complete: true })?.header.kid;
  const { key, algorithms } = server.trustedKeys.keyFor(kid);

  return jwt.verify(token, key, { algorithms, audience: server.tunnelAddress });
}

export function verifyClientToken(token: string, server: TunnelServer) {
  return verifyToken(token, server) as ClientTokenData;
}

export function verifyAgentToken(token: string, server: TunnelServer) {
  return verifyToken(token, server) as AgentTokenData;
}
