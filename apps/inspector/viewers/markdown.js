// Marked parses syntax; this renderer creates DOM nodes without accepting HTML.
class MarkdownViewer extends FileViewer {
  id = 'Markdown';
  priority = 11;
  detect(file, h) { return /^(md|markdown|mdown)$/.test(h.extension(file)); }
  inspect(file, h) {
    if (file.size > 524288) return {type:'Markdown text', facts:{Preview:'Raw content only above 512 KiB'}};
    const text = h.text(file);
    return {type:'Markdown', text, tokens:marked.lexer(text, {gfm:true}),
      facts:{Preview:'Raw HTML is displayed as text; images are not loaded. Web links open your browser only when clicked.'}};
  }
  render(file, info, container, h) {
    if (!info.tokens) { container.append(h.node('pre', file.text)); return; }
    const article = h.node('article'); article.className = 'markdown-preview';
    let nodes = 0;
    function appendTokens(parent, tokens, depth = 0) {
      if (depth > 64) throw Error('Markdown nesting limit reached');
      for (const token of tokens || []) {
        if (++nodes > 20000) throw Error('Markdown display limit reached');
        let node;
        const children = tag => {
          const element = h.node(tag);
          appendTokens(element, token.tokens, depth + 1);
          return element;
        };
        switch (token.type) {
          case 'space': continue;
          case 'heading':
            node = children('h' + Math.max(1, Math.min(6, token.depth)));
            node.id = 'markdown-' + token.text.toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-|-$/g, '');
            break;
          case 'paragraph': node = children('p'); break;
          case 'strong': node = children('strong'); break;
          case 'em': node = children('em'); break;
          case 'del': node = children('del'); break;
          case 'blockquote': node = children('blockquote'); break;
          case 'br': node = h.node('br'); break;
          case 'hr': node = h.node('hr'); break;
          case 'codespan': node = h.node('code', token.text); break;
          case 'code':
            node = h.node('pre'); node.append(h.node('code', token.text)); break;
          case 'html': node = h.node('span', token.raw || token.text); break;
          case 'image':
            node = h.node('span', '[Image: ' + (token.text || token.href) + ' — not loaded]');
            node.className = 'markdown-image'; node.title = token.href; break;
          case 'link': {
            const href = String(token.href || '');
            const safe = !/[\x00-\x20]/.test(href) && !href.startsWith('//') &&
              (/^https?:\/\//i.test(href) || !/^[a-z][a-z0-9+.-]*:/i.test(href));
            node = children(safe ? 'a' : 'span');
            if (safe) {
              node.href = href; node.title = token.title || href;
              node.onclick = event => {
                event.preventDefault();
                if (href.startsWith('#')) {
                  const target = [...article.querySelectorAll('[id]')].find(element => element.id === 'markdown-' + href.slice(1));
                  target?.scrollIntoView(); return;
                }
                document.dispatchEvent(new CustomEvent('inspector-markdown-link', {detail:{href, source:file.name}}));
              };
            }
            break;
          }
          case 'list':
            node = h.node(token.ordered ? 'ol' : 'ul');
            if (token.ordered && Number.isSafeInteger(token.start)) node.start = token.start;
            for (const item of token.items) {
              const li = h.node('li');
              if (item.task) {
                const checkbox = h.node('input'); checkbox.type = 'checkbox';
                checkbox.checked = !!item.checked; checkbox.disabled = true; li.append(checkbox);
              }
              appendTokens(li, item.tokens, depth + 1); node.append(li);
            }
            break;
          case 'table': {
            node = h.node('table');
            const header = h.node('thead'), body = h.node('tbody');
            function row(cells, tag) {
              const tr = h.node('tr');
              cells.forEach((cell, index) => {
                const td = h.node(tag);
                if (['left','right','center'].includes(token.align[index])) td.style.textAlign = token.align[index];
                appendTokens(td, cell.tokens, depth + 1); tr.append(td);
              });
              return tr;
            }
            header.append(row(token.header, 'th'));
            for (const cells of token.rows) body.append(row(cells, 'td'));
            node.append(header, body); break;
          }
          case 'text':
            node = token.tokens ? children('span') : h.node('span', token.text); break;
          default: node = h.node('span', token.text || token.raw || '');
        }
        parent.append(node);
      }
    }
    container.append(article);
    appendTokens(article, info.tokens);
  }
}
registerInspectorViewer(new MarkdownViewer());
