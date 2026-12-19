import http from 'node:http';

const received = [];
let createdId = 0;

function updateHeaders(logged, headers) {
  for (const [key, value] of Object.entries(headers)) {
    if (key === 'host') continue;
    if (Array.isArray(value)) {
      logged.headers[key] = value.join(', ');
      continue;
    }
    if (value != null) {
      logged.headers[key] = String(value);
    }
  }
}

function readBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
    });
    req.on('end', () => resolve(body));
  });
}

const server = http.createServer(async (req, res) => {
  const body = await readBody(req);
  const logged = { method: req.method, path: req.url, headers: {}, body };
  updateHeaders(logged, req.headers);
  received.push(logged);

  const sendJson = (status, payload) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(payload));
  };

  if (req.url === '/health') {
    sendJson(200, { ok: true, message: 'mock-openai' });
    return;
  }

  if (req.url === '/dump') {
    sendJson(200, { messages: received, count: received.length });
    return;
  }

  if (req.url === '/reset') {
    received.length = 0;
    sendJson(200, { ok: true });
    return;
  }

  if (req.url === '/v1/chat/completions') {
    sendJson(200, {
      id: 'chatcmpl-' + ++createdId,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: 'mock-model',
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: 'Mock OpenAI-compatible response from Storyloom test server.' },
          finish_reason: 'stop',
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 8 },
    });
    return;
  }

  if (req.url === '/v1/messages') {
    sendJson(200, {
      id: 'msg_mock',
      type: 'message',
      role: 'assistant',
      model: 'mock-anthropic',
      content: [{ type: 'text', text: 'Mock Anthropic response from Storyloom test server.' }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 10, output_tokens: 8 },
    });
    return;
  }

  if (req.url === '/api/chat') {
    sendJson(200, {
      model: 'mock-ollama',
      created_at: new Date().toISOString(),
      message: { role: 'assistant', content: 'Mock Ollama response from Storyloom test server.' },
      done: true,
      prompt_eval_count: 10,
      eval_count: 8,
    });
    return;
  }

  sendJson(404, { error: 'not_found' });
});

server.listen(3100, () => {
  console.log('mock-llm on http://localhost:3100');
});
