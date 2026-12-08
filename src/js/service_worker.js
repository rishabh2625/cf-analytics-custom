function enableSidePanelOnActionClick() {
    if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
        chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(error => {
            console.error('CF Analytics: Failed to set side panel behavior:', error);
        });
    }
}

enableSidePanelOnActionClick();

chrome.runtime.onInstalled.addListener(() => {
    enableSidePanelOnActionClick();
});

chrome.runtime.onStartup.addListener(() => {
    enableSidePanelOnActionClick();
});

chrome.runtime.onMessage.addListener(function (request, sender, sendResponse) {
    if (request.todo == "appendHTML") {
        fetch(chrome.runtime.getURL('src/graph.html'))
            .then(response => response.text())
            .then(html => {
                sendResponse({
                    htmlResponse: html,
                });
            })
            .catch(error => {
                console.error('Error fetching graph.html:', error);
            });
        return true;
    }
});
