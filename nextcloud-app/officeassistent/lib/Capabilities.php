<?php

declare(strict_types=1);

namespace OCA\OfficeAssistent;

use OCA\OfficeAssistent\AppInfo\Application;
use OCP\Capabilities\ICapability;
use OCP\IURLGenerator;

/**
 * Het menu van de desktop- en mobiele clients (Client Integration API, vanaf
 * Desktop 33, Android 3.36, iOS 7.3): *Office Assistent* bij elk bestand en
 * elke map. De client vraagt dan /api/v1/openen/{fileId}; het antwoord is een
 * link naar Bestanden met het tabblad van de assistent open.
 */
class Capabilities implements ICapability {
	public function __construct(
		private IURLGenerator $url,
	) {
	}

	/** @return array<string, array<string, mixed>> */
	public function getCapabilities(): array {
		return [
			'client_integration' => [
				Application::APP_ID => [
					'version' => 0.1,
					'context-menu' => [
						[
							'name' => 'Office Assistent',
							'url' => '/ocs/v2.php/apps/' . Application::APP_ID . '/api/v1/openen/{fileId}',
							'method' => 'GET',
							'icon' => $this->url->imagePath(Application::APP_ID, 'app.svg'),
						],
					],
				],
			],
		];
	}
}
