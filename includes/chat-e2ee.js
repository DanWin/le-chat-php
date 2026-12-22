(() => {
	'use strict';

	const script = document.currentScript;
	if (!script || !window.crypto || !crypto.subtle || !window.TextEncoder || !window.TextDecoder
		|| !window.sessionStorage || !window.URLSearchParams || !window.MutationObserver) return;

	const PREFIX = 'LCE2EE1:';
	const VERSION = 'le-chat-e2ee-v1';
	const encoder = new TextEncoder();
	const decoder = new TextDecoder('utf-8', { fatal: true });
	const encoderOptions = { name: 'RSA-OAEP', hash: 'SHA-256' };
	let sharedStorage;
	let keyCoordinator;
	try {
		sharedStorage = window.top.sessionStorage;
		keyCoordinator = window.top.leChatE2eeKeys || (window.top.leChatE2eeKeys = new Map());
		const probe = 'le-chat-e2ee-probe:' + script.dataset.session;
		sharedStorage.setItem(probe, '1');
		sharedStorage.removeItem(probe);
	} catch (error) {
		return;
	}
	const storageKey = 'le-chat-e2ee-v1:' + script.dataset.session;
	let keyState;
	let localPrivateKey;
	const peerKeys = new Map();
	const registrations = new Map();
	const labels = (() => {
		try { return JSON.parse(script.dataset.labels || '{}'); } catch (error) { return {}; }
	})();

	function encodeBase64(buffer) {
		const bytes = new Uint8Array(buffer);
		let binary = '';
		for (let offset = 0; offset < bytes.length; offset += 0x8000) {
			binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
		}
		return btoa(binary);
	}

	function decodeBase64(value) {
		const binary = atob(value);
		const bytes = new Uint8Array(binary.length);
		for (let index = 0; index < bytes.length; index++) bytes[index] = binary.charCodeAt(index);
		return bytes;
	}

	function validState(state) {
		return state && typeof state.privateKey === 'string' && typeof state.publicKey === 'string'
			&& /^[a-f0-9]{64}$/.test(state.keyId) && /^[A-Za-z0-9+/]+={0,2}$/.test(state.publicKey)
			&& state.privateKey.length < 16384 && state.publicKey.length < 4096;
	}

	function normalizeMessage(value, multiline) {
		const normalized = value.replace(/\r\n?/g, '\n').trim().replace(/[\t\f\v ]+/g, ' ');
		if (!multiline) return normalized.replace(/\n/g, ' ');
		return normalized.split('\n').map(line => line.trim()).join('\n')
			.replace(/\n{3,}/g, '\n\n').replace(/(?:\n\n)+$/g, '').trim();
	}

	function additionalData(envelope) {
		return encoder.encode(JSON.stringify([VERSION, envelope.from, envelope.to, envelope.sender.id, envelope.recipient.id, envelope.style]));
	}

	async function keyIdFor(bytes) {
		return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
	}

	async function generateKey() {
		const pair = await crypto.subtle.generateKey({
			name: 'RSA-OAEP', modulusLength: 2048,
			publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256'
		}, true, ['encrypt', 'decrypt']);
		const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
		const publicKey = encodeBase64(await crypto.subtle.exportKey('spki', pair.publicKey));
		const keyId = await keyIdFor(decodeBase64(publicKey));
		const nextState = { privateKey: JSON.stringify(privateJwk), publicKey, keyId };
		sharedStorage.setItem(storageKey, JSON.stringify(nextState));
		return nextState;
	}

	function getKey() {
		if (keyState) return Promise.resolve(keyState);
		if (keyCoordinator.has(storageKey)) return keyCoordinator.get(storageKey);
		const initialize = (async () => {
			try {
				let saved;
				try { saved = JSON.parse(sharedStorage.getItem(storageKey) || 'null'); } catch (error) { saved = null; }
				if (validState(saved)) return saved;
				return await generateKey();
			} catch (error) {
				return null;
			}
		})();
		const pending = initialize.then(state => {
			keyState = state;
			return state;
		}).finally(() => { keyCoordinator.delete(storageKey); });
		keyCoordinator.set(storageKey, pending);
		return pending;
	}

	async function registerPublicKey(form, state) {
		if (!form || !state) throw new Error('Missing public key form');
		const publicField = form.elements.e2ee_public_key;
		if (publicField) publicField.value = state.publicKey;
		if (registrations.get(form) === state.keyId) return;
		const body = new URLSearchParams({ action: 'e2ee_register', session: script.dataset.session, public_key: state.publicKey, key_id: state.keyId });
		const response = await fetch(script.dataset.script, { method: 'POST', credentials: 'same-origin', cache: 'no-store', body });
		if (!response.ok) throw new Error('Public key registration failed');
		const result = await response.json();
		if (!result || result.key_id !== state.keyId) throw new Error('Public key registration mismatch');
		registrations.set(form, state.keyId);
	}

	async function publicKeyFor(nickname) {
		const cached = peerKeys.get(nickname);
		if (cached) return cached;
		const request = (async () => {
			const body = new URLSearchParams({ session: script.dataset.session, nickname });
			const response = await fetch(script.dataset.script + '?action=e2ee_key&' + body, { credentials: 'same-origin', cache: 'no-store' });
			if (!response.ok) throw new Error('No encryption key');
			const record = await response.json();
			if (!record || typeof record.public_key !== 'string' || !/^[a-f0-9]{64}$/.test(record.key_id)) throw new Error('Invalid public key');
			const bytes = decodeBase64(record.public_key);
			const id = await keyIdFor(bytes);
			if (id !== record.key_id) throw new Error('Mismatched public key');
			const key = await crypto.subtle.importKey('spki', bytes, encoderOptions, false, ['encrypt']);
			return { key, id: record.key_id };
		})();
		peerKeys.set(nickname, request);
		try { return await request; } catch (error) { peerKeys.delete(nickname); throw error; }
	}


	async function encryptForm(form, state) {
		const recipient = String(new FormData(form).get('sendto') || '');
		if (!recipient || recipient.startsWith('s ') || !script.dataset.nickname) return null;
		if (form.elements.file && form.elements.file.files.length) return null;
		const message = form.elements.message;
		if (message.maxLength >= 0 && message.value.length > message.maxLength) return null;
		const plaintext = normalizeMessage(message.value, Boolean(form.elements.multi));
		if (!plaintext || plaintext.length > 8192) return null;
		await registerPublicKey(form, state);
		const recipientKey = await publicKeyFor(recipient);
		const ownKey = { key: await crypto.subtle.importKey('spki', decodeBase64(state.publicKey), encoderOptions, false, ['encrypt']), id: state.keyId };
		const aesKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
		const rawKey = await crypto.subtle.exportKey('raw', aesKey);
		const iv = crypto.getRandomValues(new Uint8Array(12));
		const envelope = {
			v: 1, alg: 'RSA-OAEP-256+A256GCM', from: script.dataset.nickname, to: recipient,
			sender: { id: ownKey.id, key: '' }, recipient: { id: recipientKey.id, key: '' },
			style: script.dataset.style || '', iv: encodeBase64(iv), ciphertext: ''
		};
		const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: additionalData(envelope), tagLength: 128 }, aesKey, encoder.encode(plaintext));
		const wraps = await Promise.all([ownKey.key, recipientKey.key].map(key => crypto.subtle.encrypt({ name: 'RSA-OAEP' }, key, rawKey)));
		envelope.sender.key = encodeBase64(wraps[0]);
		envelope.recipient.key = encodeBase64(wraps[1]);
		envelope.ciphertext = encodeBase64(encrypted);
		return PREFIX + JSON.stringify(envelope);
	}

	function bindForm(form) {
		if (form.dataset.e2eeBound || !form.elements.message || !form.elements.sendto) return;
		form.dataset.e2eeBound = '1';
		let busy = false;
		form.addEventListener('submit', event => {
			if (form.dataset.e2eeReady === '1' || event.defaultPrevented) return;
			event.preventDefault();
			if (busy) return;
			const message = form.elements.message;
			const envelopeField = form.elements.e2ee_envelope;
			const original = message.value;
			busy = true;
			getKey().then(async state => {
				let encrypted = null;
				if (state) encrypted = await encryptForm(form, state);
				if (encrypted) {
					message.value = encrypted;
					if (envelopeField) envelopeField.value = '1';
				} else {
					message.value = original;
					if (envelopeField) envelopeField.value = '';
				}
				form.dataset.e2eeReady = '1';
				if (typeof form.requestSubmit === 'function') form.requestSubmit();
				else HTMLFormElement.prototype.submit.call(form);
			}).catch(() => {
				message.value = original;
				if (envelopeField) envelopeField.value = '';
				form.dataset.e2eeReady = '1';
				if (typeof form.requestSubmit === 'function') form.requestSubmit();
				else HTMLFormElement.prototype.submit.call(form);
			}).finally(() => { busy = false; });
		});
		form.addEventListener('reset', () => {
			if (form.elements.e2ee_envelope) form.elements.e2ee_envelope.value = '';
			delete form.dataset.e2eeReady;
		});
	}

	async function privateKeyFor(state) {
		if (localPrivateKey && keyState === state) return localPrivateKey;
		const jwk = JSON.parse(state.privateKey);
		localPrivateKey = await crypto.subtle.importKey('jwk', jwk, encoderOptions, false, ['decrypt']);
		return localPrivateKey;
	}

	async function decryptEnvelope(envelope) {
		if (!envelope || envelope.v !== 1 || envelope.alg !== 'RSA-OAEP-256+A256GCM'
			|| typeof envelope.from !== 'string' || typeof envelope.to !== 'string'
			|| !envelope.sender || !envelope.recipient || typeof envelope.style !== 'string') throw new Error('Invalid envelope');
		let id;
		let wrapped;
		if (envelope.to === script.dataset.nickname) { id = envelope.recipient.id; wrapped = envelope.recipient.key; }
		else if (envelope.from === script.dataset.nickname) { id = envelope.sender.id; wrapped = envelope.sender.key; }
		else throw new Error('Not a participant');
		const state = await getKey();
		if (!state || id !== state.keyId || typeof wrapped !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(wrapped)
			|| !/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.iv) || !/^[A-Za-z0-9+/]+={0,2}$/.test(envelope.ciphertext)
			|| !/^[a-f0-9]{64}$/.test(envelope.sender.id) || !/^[a-f0-9]{64}$/.test(envelope.recipient.id)) throw new Error('Key unavailable');
		const privateKey = await privateKeyFor(state);
		const rawKey = await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, privateKey, decodeBase64(wrapped));
		const aesKey = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
		const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decodeBase64(envelope.iv), additionalData: additionalData(envelope), tagLength: 128 }, aesKey, decodeBase64(envelope.ciphertext));
		return { text: decoder.decode(plaintext), style: envelope.style };
	}

	function renderPlaintext(container, text) {
		container.replaceChildren();
		const lines = text.split('\n');
		lines.forEach((line, index) => {
			if (index) container.append(document.createElement('br'));
			container.append(document.createTextNode(line));
		});
	}

	async function decryptBody(body) {
		if (body.dataset.e2eeState === 'decrypted' || body.dataset.e2eeState === 'decrypting') return;
		const source = body.querySelector('script.e2ee-envelope');
		const content = body.querySelector('.e2ee-content');
		if (!source || !content) return;
		body.dataset.e2eeState = 'decrypting';
		try {
			const result = await decryptEnvelope(JSON.parse(source.textContent));
			renderPlaintext(content, result.text);
			content.className = 'e2ee-content e2ee-text';
			content.style.cssText = result.style;
			body.dataset.e2eeState = 'decrypted';
		} catch (error) {
			body.dataset.e2eeState = 'unavailable';
			content.textContent = labels.invalid || labels.unavailable || content.textContent;
		}
	}

	function scan(root) {
		if (!root) return;
		const forms = [];
		const bodies = [];
		if (root.nodeType === Node.ELEMENT_NODE) {
			if (root.matches('form')) forms.push(root);
			if (root.matches('.e2ee-body')) bodies.push(root);
		}
		if (root.querySelectorAll) {
			forms.push(...root.querySelectorAll('form'));
			bodies.push(...root.querySelectorAll('.e2ee-body'));
		}
		forms.forEach(bindForm);
		bodies.forEach(decryptBody);
	}

	async function publishKeys(state) {
		const form = document.querySelector('form');
		if (!form) return;
		try { await registerPublicKey(form, state); } catch (error) { /* A later send retries registration. */ }
	}

	getKey().then(state => {
		scan(document);
		if (state) publishKeys(state);
	});
	const observer = new MutationObserver(mutations => {
		for (const mutation of mutations) mutation.addedNodes.forEach(scan);
	});
	observer.observe(document.body, { childList: true, subtree: true });
	scan(document);
})();
