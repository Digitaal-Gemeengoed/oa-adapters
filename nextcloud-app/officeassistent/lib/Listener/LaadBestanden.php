<?php

declare(strict_types=1);

namespace OCA\OfficeAssistent\Listener;

use OCA\OfficeAssistent\AppInfo\Application;
use OCA\OfficeAssistent\Instellingen;
use OCA\OfficeAssistent\Migration\InitMetadata;
use OCP\AppFramework\Services\IInitialState;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\FilesMetadata\IFilesMetadataManager;
use OCP\Util;

/** @template-implements IEventListener<Event> */
class LaadBestanden implements IEventListener {
	private static bool $geladen = false;

	public function __construct(
		private IInitialState $initialState,
		private Instellingen $instellingen,
		private IFilesMetadataManager $metadataManager,
	) {
	}

	public function handle(Event $event): void {
		if (self::$geladen) {
			return;
		}
		self::$geladen = true;
		InitMetadata::zorgVoor($this->metadataManager);
		$this->initialState->provideInitialState('basis', $this->instellingen->basis());
		Util::addInitScript(Application::APP_ID, 'officeassistent-init');
		Util::addScript(Application::APP_ID, 'officeassistent-main', 'files');
	}
}
