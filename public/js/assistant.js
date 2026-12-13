(function () {
  const form = document.querySelector('[data-assistant]');
  if (!form || !window.TextDecoderStream || !window.AbortController) return;

  const card = form.closest('section');
  const status = card.querySelector('[data-status]');
  const answer = card.querySelector('[data-answer]');
  const problem = card.querySelector('[data-error]');
  const submit = form.querySelector('[type="submit"]');
  const stop = form.querySelector('[data-stop]');
  let controller;
  stop.addEventListener('click', () => controller?.abort());

  async function readAnswer(body) {
    const reader = body.pipeThrough(new TextDecoderStream()).getReader();
    let pending = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error('Incomplete response');
      const lines = (pending + value).split('\n');
      pending = lines.pop();
      for (const line of lines) {
        if (!line) continue;
        const event = JSON.parse(line);
        if (event.done) return event.problem;
        if (answer.hidden) {
          answer.hidden = false;
          status.textContent = form.dataset.writing;
        }
        answer.append(event.text);
      }
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (controller) return;
    const body = new URLSearchParams(new FormData(form));
    controller = new AbortController();
    const timer = setTimeout(() => controller.abort('timeout'), 130000);
    submit.disabled = true;
    stop.hidden = false;
    form.elements.question.readOnly = true;
    answer.textContent = '';
    answer.hidden = true;
    problem.hidden = true;
    status.hidden = false;
    status.textContent = form.dataset.waiting;
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { Accept: 'application/x-ndjson' },
        body,
        signal: controller.signal,
      });
      if (response.redirected) {
        location.assign(response.url);
        return;
      }
      if (!response.ok || !response.headers.get('content-type')?.includes('application/x-ndjson')) {
        throw new Error('Unexpected response');
      }
      const message = await readAnswer(response.body);
      status.hidden = true;
      if (message) {
        problem.textContent = message;
        problem.hidden = false;
      }
    } catch {
      status.textContent = controller.signal.reason?.name === 'AbortError'
        ? form.dataset.stopped : form.dataset.interrupted;
    } finally {
      clearTimeout(timer);
      controller = null;
      submit.disabled = false;
      stop.hidden = true;
      form.elements.question.readOnly = false;
    }
  });
})();
