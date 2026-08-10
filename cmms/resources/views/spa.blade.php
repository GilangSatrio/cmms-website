<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="csrf-token" content="{{ csrf_token() }}" />
    <title>CMMS — Computerized Maintenance Management System</title>
    <link rel="stylesheet" href="/css/app.css" />
</head>
<body class="bg-gray-100 dark:bg-gray-900 text-gray-900 dark:text-gray-100">

    <div id="app">
        <!-- SPA shell: topbar, sidebar, and main content area are rendered by app.js -->
        <noscript>
            <p class="p-4 text-red-600">JavaScript is required to use this application.</p>
        </noscript>
    </div>

    <script type="module" src="/js/app.js"></script>
</body>
</html>
