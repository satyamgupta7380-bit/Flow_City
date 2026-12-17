// Keep authenticated pages, location data and service responses out of the cache.
self.addEventListener("fetch", (event) => {
  if (
    event.request.mode === "navigate" &&
    new URL(event.request.url).origin === self.location.origin
  ) {
    event.respondWith(
      fetch(event.request).catch(
        () =>
          new Response(
            '<meta name="viewport" content="width=device-width"><title>FlowCity offline</title><h2>FlowCity is offline</h2><p>Live routes, sharing and SOS need a connection. No emergency request was sent from this page.</p><a href="/">Try again</a>',
            {
              headers: {
                "Content-Type": "text/html;charset=utf-8",
                "Cache-Control": "no-store",
              },
            },
          ),
      ),
    );
  }
});
