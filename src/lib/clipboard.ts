/**
 * Copia texto para a área de transferência. `navigator.clipboard` só existe em
 * contexto seguro (HTTPS/localhost); acessando pelo IP via http cai no
 * `execCommand`, que ainda funciona dentro de um clique.
 */
export async function copyText(text: string): Promise<boolean> {
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // tenta o fallback
    }
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "0";
  area.style.left = "0";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  area.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

/** Copia; se o navegador recusar, abre um prompt com o texto selecionável. */
export async function copyOrPrompt(text: string): Promise<boolean> {
  const ok = await copyText(text);
  if (!ok) window.prompt("Copie:", text);
  return ok;
}
