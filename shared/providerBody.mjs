// Bounded UTF-8 decoding shared by Node fetch and Android's restricted bridge.
export async function readProviderText(response, limit) {
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw Object.assign(Error('Provider response too large.'), { status: 413 });
  }
  if (!response.body) throw Error('Provider returned an empty response.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      size += value.byteLength;
      if (size > limit) throw Object.assign(Error('Provider response too large.'), { status: 413 });
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
