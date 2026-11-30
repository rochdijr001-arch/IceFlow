// Static page served when server rendering crashes. It runs outside React and i18n, so it
// shows both languages (French, then Arabic right-to-left).
export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <title>IceFlow</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      body { font: 15px/1.6 system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif; background: #f5fafd; color: #0f172a; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 1.5rem; }
      .card { max-width: 30rem; width: 100%; text-align: center; padding: 2rem; }
      h1 { font-size: 1.2rem; margin: 0 0 0.25rem; }
      p { color: #475569; margin: 0 0 1rem; }
      [dir="rtl"] { margin-top: 1.25rem; }
      .actions { display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap; margin-top: 1.5rem; }
      a, button { padding: 0.5rem 1rem; border-radius: 0.5rem; font: inherit; cursor: pointer; text-decoration: none; border: 1px solid transparent; }
      .primary { background: #008ccc; color: #fff; }
      .secondary { background: #fff; color: #0f172a; border-color: #cbd5e1; }
    </style>
  </head>
  <body>
    <div class="card">
      <div lang="fr">
        <h1>Cette page n'a pas pu se charger</h1>
        <p>Une erreur s'est produite. Réessayez ou revenez à l'accueil.</p>
      </div>
      <div lang="ar" dir="rtl">
        <h1>تعذّر تحميل هذه الصفحة</h1>
        <p>حدث خطأ. أعِد المحاولة أو عُد إلى الصفحة الرئيسية.</p>
      </div>
      <div class="actions">
        <button class="primary" onclick="location.reload()">Réessayer · إعادة المحاولة</button>
        <a class="secondary" href="/">Accueil · الرئيسية</a>
      </div>
    </div>
  </body>
</html>`;
}
