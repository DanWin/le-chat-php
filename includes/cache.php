<?php

interface CacheBackend
{
	public function get(string $key): mixed;
	public function set(string $key, mixed $value, int $ttl=0): bool;
	public function delete(string $key): bool;
}

final class CacheStore
{
	private ?CacheBackend $backend;

	public function __construct(?CacheBackend $backend=null)
	{
		$this->backend=$backend;
	}

	public function configure(string $backend, array $config): void
	{
		$this->backend=self::fromConfig($backend, $config)->backend;
	}

	public static function fromConfig(string $backend, array $config): self
	{
		if($backend==='none'){
			return new self();
		}
		if($backend==='memcached'){
			if(!extension_loaded('memcached')){
				throw new RuntimeException(_('The PHP memcached extension is required for the selected cache backend. Install it or set CACHE_BACKEND to "none".'));
			}
			$client=new \Memcached();
			if(!$client->addServer((string) ($config['memcached_host'] ?? 'localhost'), (int) ($config['memcached_port'] ?? 11211))){
				throw new RuntimeException(_('Could not configure the memcached cache backend.'));
			}
			return new self(new MemcachedCacheBackend($client));
		}
		if($backend==='apcu'){
			if(!extension_loaded('apcu') || !function_exists('apcu_enabled') || !apcu_enabled()){
				throw new RuntimeException(_('The APCu extension must be installed and enabled for the APCu cache backend.'));
			}
			return new self(new ApcuCacheBackend());
		}
		if($backend==='redis'){
			if(!extension_loaded('redis')){
				throw new RuntimeException(_('The PHP Redis extension is required for the Redis cache backend.'));
			}
			$client=new \Redis([
				'host' => (string) ($config['redis_host'] ?? 'localhost'),
				'port' => (int) ($config['redis_port'] ?? 6379)
			]);
			if(!$client->setOption(\Redis::OPT_SERIALIZER, \Redis::SERIALIZER_PHP)){
				throw new RuntimeException(_('Could not configure serialization for the Redis cache backend.'));
			}
			return new self(new RedisCacheBackend($client));
		}
		throw new RuntimeException(sprintf(_('Unknown cache backend: %s'), $backend));
	}

	public function isEnabled(): bool
	{
		return $this->backend!==null;
	}

	public function get(string $key): mixed
	{
		return $this->backend?->get($key);
	}

	public function set(string $key, mixed $value, int $ttl=0): bool
	{
		return $this->backend?->set($key, $value, $ttl) ?? false;
	}

	public function delete(string $key): bool
	{
		return $this->backend?->delete($key) ?? false;
	}
}

final class MemcachedCacheBackend implements CacheBackend
{
	private object $client;

	public function __construct(object $client)
	{
		$this->client=$client;
	}

	public function get(string $key): mixed
	{
		$value=$this->client->get($key);
		return $this->client->getResultCode()===\Memcached::RES_SUCCESS ? $value : null;
	}

	public function set(string $key, mixed $value, int $ttl=0): bool
	{
		return $this->client->set($key, $value, $ttl);
	}

	public function delete(string $key): bool
	{
		return $this->client->delete($key);
	}
}

final class ApcuCacheBackend implements CacheBackend
{
	public function get(string $key): mixed
	{
		$value=apcu_fetch($key, $success);
		return $success ? $value : null;
	}

	public function set(string $key, mixed $value, int $ttl=0): bool
	{
		return apcu_store($key, $value, $ttl);
	}

	public function delete(string $key): bool
	{
		return apcu_delete($key);
	}
}

final class RedisCacheBackend implements CacheBackend
{
	private object $client;

	public function __construct(object $client)
	{
		$this->client=$client;
	}

	public function get(string $key): mixed
	{
		$value=$this->run(fn()=>$this->client->get($key));
		return $value===false ? null : $value;
	}

	public function set(string $key, mixed $value, int $ttl=0): bool
	{
		$result=$this->run(function () use ($key, $value, $ttl){
			return $ttl>0 ? $this->client->setex($key, $ttl, $value) : $this->client->set($key, $value);
		});
		return $result===true;
	}

	public function delete(string $key): bool
	{
		$result=$this->run(fn()=>$this->client->del($key));
		return is_int($result) && $result>0;
	}

	private function run(callable $operation): mixed
	{
		if(method_exists($this->client, 'clearLastError')){
			$this->client->clearLastError();
		}
		try{
			$result=$operation();
		}catch(\RedisException $e){
			$this->logError($e->getMessage());
			return null;
		}
		if(method_exists($this->client, 'getLastError')){
			$error=$this->client->getLastError();
			if(is_string($error) && $error!==''){
				$this->logError($error);
				if(method_exists($this->client, 'clearLastError')){
					$this->client->clearLastError();
				}
				return null;
			}
		}
		return $result;
	}

	private function logError(string $message): void
	{
		error_log('Redis cache operation failed: '.$message);
	}
}
