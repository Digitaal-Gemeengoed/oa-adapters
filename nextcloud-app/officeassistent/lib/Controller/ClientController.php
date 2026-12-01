<?php

declare(strict_types=1);

namespace OCA\OfficeAssistent\Controller;

use OCA\OfficeAssistent\AppInfo\Application;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\ApiRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\DataResponse;
use OCP\AppFramework\OCSController;
use OCP\Files\IRootFolder;
use OCP\IRequest;
use OCP\IURLGenerator;
use OCP\IUserSession;

/** Voor het menu van de desktop- en mobiele clients: een link naar de assistent in Bestanden. */
class ClientController extends OCSController {
	public function __construct(
		IRequest $request,
		private IRootFolder $rootFolder,
		private IUserSession $userSession,
		private IURLGenerator $url,
	) {
		parent::__construct(Application::APP_ID, $request);
	}

	#[NoAdminRequired]
	#[ApiRoute(verb: 'GET', url: '/api/v1/openen/{fileId}')]
	public function openen(int $fileId): DataResponse {
		$gebruiker = $this->userSession->getUser();
		$node = $gebruiker === null ? null : $this->rootFolder->getUserFolder($gebruiker->getUID())->getFirstNodeById($fileId);
		if ($node === null) {
			return new DataResponse(['version' => 0.1, 'tooltip' => 'Dit bestand is niet gevonden.'], Http::STATUS_NOT_FOUND);
		}
		$adres = $this->url->getAbsoluteURL($this->url->linkToRoute('files.view.showFile', ['fileid' => $fileId]) . '?opendetails=true');
		return new DataResponse([
			'version' => 0.1,
			'root' => [
				'orientation' => 'vertical',
				'rows' => [
					['children' => [['element' => 'URL', 'text' => 'Office Assistent openen voor ' . $node->getName(), 'url' => $adres]]],
				],
			],
		]);
	}
}
