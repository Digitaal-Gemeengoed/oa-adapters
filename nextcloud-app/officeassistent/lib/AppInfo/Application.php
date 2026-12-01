<?php

declare(strict_types=1);

namespace OCA\OfficeAssistent\AppInfo;

use OCA\Files\Event\LoadAdditionalScriptsEvent;
use OCA\Files\Event\LoadSidebar;
use OCA\OfficeAssistent\Capabilities;
use OCA\OfficeAssistent\Listener\Beveiliging;
use OCA\OfficeAssistent\Listener\LaadBestanden;
use OCP\AppFramework\App;
use OCP\AppFramework\Bootstrap\IBootContext;
use OCP\AppFramework\Bootstrap\IBootstrap;
use OCP\AppFramework\Bootstrap\IRegistrationContext;
use OCP\Security\CSP\AddContentSecurityPolicyEvent;

/**
 * De Office Assistent in Bestanden. De app zelf is dun: een tabblad in de
 * zijbalk met de pagina van de assistent (een iframe op het adres van de
 * assistent), een menu-item, tekentjes in de lijst, en de metadata
 * oa-afdruk en oa-kenmerken bij het bestand. Wat er met de bestanden gebeurt,
 * doet de pagina van de assistent; zo hoeft deze app zelden bij.
 */
class Application extends App implements IBootstrap {
	public const APP_ID = 'officeassistent';

	public function __construct() {
		parent::__construct(self::APP_ID);
	}

	public function register(IRegistrationContext $context): void {
		$context->registerEventListener(LoadAdditionalScriptsEvent::class, LaadBestanden::class);
		$context->registerEventListener(LoadSidebar::class, LaadBestanden::class);
		$context->registerEventListener(AddContentSecurityPolicyEvent::class, Beveiliging::class);
		$context->registerCapability(Capabilities::class);
	}

	public function boot(IBootContext $context): void {
	}
}
