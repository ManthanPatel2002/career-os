#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CareerOSClient } from './client';
import { buildServer, startHttp } from './server';
import { SERVERS } from './tools';

const USAGE = `Usage: careeros-mcp <${Object.keys(SERVERS).join('|')}|all> [--http] [--port 4310]

Environment:
  CAREEROS_TOKEN            MCP access token from CareerOS (Settings → MCP access tokens). Required.
  CAREEROS_API_URL          CareerOS API base URL. Default http://127.0.0.1:4000/api/v1
  CAREEROS_MCP_HTTP_SECRET  With --http: bearer secret clients must send (24+ characters).

STDIO is the default (for Claude Desktop, Claude Code and other local MCP clients).
--http serves Streamable HTTP on 127.0.0.1 only, at /mcp.`;

async function main() {
  const args = process.argv.slice(2);
  const which = args.find((a) => !a.startsWith('--'));
  if (!which || args.includes('--help')) {
    process.stderr.write(USAGE + '\n');
    process.exit(which ? 0 : 1);
  }
  const client = new CareerOSClient({ baseUrl: process.env.CAREEROS_API_URL ?? 'http://127.0.0.1:4000/api/v1', token: process.env.CAREEROS_TOKEN ?? '' });
  if (args.includes('--http')) {
    const i = args.indexOf('--port');
    const port = i >= 0 ? Number(args[i + 1]) : 4310;
    await startHttp(which, client, { port, secret: process.env.CAREEROS_MCP_HTTP_SECRET ?? '' });
    process.stderr.write(`careeros-mcp ${which}: http://127.0.0.1:${port}/mcp\n`);
    return;
  }
  const server = buildServer(which, client);
  await server.connect(new StdioServerTransport());
  // stdout carries the protocol; logs go to stderr only.
  process.stderr.write(`careeros-mcp ${which}: ready on stdio\n`);
}

main().catch((e) => {
  process.stderr.write(`careeros-mcp: ${(e as Error).message}\n`);
  process.exit(1);
});
