'use strict';

(() => {
	const script = document.currentScript;
	const interval = Math.max(5, Number(script.dataset.interval) || 20) * 1000;
	const announcement = document.getElementById('refresh-announcement');
	let requestInProgress = false;

	function playNotificationSound(type) {
		const soundId = Number(script.dataset[`${type}Sound`]);
		if (!Number.isInteger(soundId) || soundId < 1 || soundId > 24) return;
		new Audio(`sounds/${soundId}.mp3`).play().catch(error => {
			console.warn('Unable to play message notification sound', error);
		});
	}

	function applyDelta(delta) {
		const currentMessages = document.getElementById('messages');
		const currentState = document.getElementById('message-refresh-state');
		if (!delta || typeof delta.messages_html !== 'string' || typeof delta.session_expiry_notice_html !== 'string'
			|| !currentMessages || !currentState || !Array.isArray(delta.active_ids) || !Number.isFinite(Number(delta.cursor))) return;
		const messagesTemplate = document.createElement('template');
		messagesTemplate.innerHTML = delta.messages_html;
		const deltaMessages = messagesTemplate.content.querySelector('#messages');
		const expiryTemplate = document.createElement('template');
		expiryTemplate.innerHTML = delta.session_expiry_notice_html;
		const updatedExpiryNotice = expiryTemplate.content.querySelector('#session-expiry-notice');
		if (!deltaMessages) return;
		const activeIds = delta.active_ids;
		const existingNodes = new Map(Array.from(currentMessages.querySelectorAll('.msg[id]'), message => [message.id, message]));
		const newNodes = Array.from(deltaMessages.querySelectorAll('.msg[id]')).filter(message => !existingNodes.has(message.id));
		const notificationTypes = new Set(newNodes.map(message => message.dataset.notificationType)
			.filter(type => type === 'room' || type === 'private'));
		for (const type of notificationTypes) playNotificationSound(type);
		const deltaCursor = Number(delta.cursor);
		const container = currentMessages.closest('.messages, .pm_messages') || document.scrollingElement;
		const previousScrollTop = container.scrollTop;
		const wasAtBottom = previousScrollTop + container.clientHeight >= container.scrollHeight - 2;
		const oldScrollHeight = container.scrollHeight;
		const activeIdSet = new Set(activeIds.map(id => `message-${id}`));
		for (const [id, message] of existingNodes) {
			if (!activeIdSet.has(id)) message.remove();
		}
		const appendToBottom = script.dataset.ascending === '1';
		if (appendToBottom) {
			for (const message of newNodes) currentMessages.append(message);
		} else {
			for (const message of newNodes.slice().reverse()) currentMessages.prepend(message);
		}
		currentState.dataset.cursor = String(deltaCursor);
		currentState.dataset.activeIds = JSON.stringify(activeIds);
		if (appendToBottom && wasAtBottom) container.scrollTop = container.scrollHeight;
		else if (!appendToBottom && newNodes.length > 0) container.scrollTop = previousScrollTop + (container.scrollHeight - oldScrollHeight);

		const currentExpiryNotice = document.getElementById('session-expiry-notice');
		if (currentExpiryNotice && updatedExpiryNotice) currentExpiryNotice.replaceWith(updatedExpiryNotice);
		if (newNodes.length > 0 && announcement) announcement.textContent = script.dataset.announcement;
	}

	async function refresh() {
		if (requestInProgress) return;
		requestInProgress = true;
		try {
			const currentMessages = document.getElementById('messages');
			const currentState = document.getElementById('message-refresh-state');
			if (!currentMessages || !currentState) return;
			const url = new URL(window.location.href);
			url.searchParams.set('_refresh', Date.now().toString());
			const body = new URLSearchParams({
				js_refresh: '1',
				js_delta: '1',
				after_id: currentState.dataset.cursor || '0',
			});
			const response = await fetch(url, {
				method: 'POST',
				body,
				credentials: 'same-origin',
				cache: 'no-store'
			});
			if (!response.ok) {
				if (response.status === 401) {
					const error = await response.json();
					const errorDocument = new DOMParser().parseFromString(error.error, 'text/html');
					document.documentElement.replaceWith(errorDocument.documentElement);
				} else {
					const errorDocument = new DOMParser().parseFromString(await response.text(), 'text/html');
					document.documentElement.replaceWith(errorDocument.documentElement);
				}
				return;
			}
			const delta = await response.json();
			applyDelta(delta);
		} catch (error) {
			// Keep the current messages available if the connection temporarily fails.
		} finally {
			requestInProgress = false;
		}
	}

	const nativeRefresh = document.querySelector('meta[http-equiv="Refresh"]');
	if (nativeRefresh) {
		const refreshContent = nativeRefresh.getAttribute('content') || '';
		const refreshUrl = refreshContent.split(/;\s*URL=/i)[1];
		if (refreshUrl) {
			const currentUrl = new URL(refreshUrl.trim(), window.location.href);
			currentUrl.searchParams.set('js_refresh', '1');
			window.location.replace(currentUrl.toString());
		}
	}
	document.documentElement.classList.add('js-refresh-enabled');
	window.setInterval(refresh, interval);
})();
