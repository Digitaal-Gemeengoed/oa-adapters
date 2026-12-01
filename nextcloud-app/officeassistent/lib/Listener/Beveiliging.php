<?php

declare(strict_types=1);

namespace OCA\OfficeAssistent\Listener;

use OCA\OfficeAssistent\Instellingen;
use OCP\AppFramework\Http\EmptyContentSecurityPolicy;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\Security\CSP\AddContentSecurityPolicyEvent;

/**
 * De pagina van de assistent mag in een iframe (frame-src); de assistent
 * zelf zegt op haar beurt welke Nextcloud haar mag inbedden (frame-ancestors).
 *
 * @template-implements IEventListener<Event>
 */
class Beveiliging implements IEventListener {
	public function __construct(
		private Instellingen $instellingen,
	) {
	}

	public function handle(Event $event): void {
		if (!($event instanceof AddContentSecurityPolicyEvent)) {
			return;
		}
		$basis = $this->instellingen->basis();
		if ($basis === '') {
			return;
		}
		$csp = new EmptyContentSecurityPolicy();
		$csp->addAllowedFrameDomain($basis);
		$event->addPolicy($csp);
	}
}
